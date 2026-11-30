//go:build windows

package process

import (
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
)

const (
	windowsCreateNewConsole      = 0x00000010
	windowsCreateNewProcessGroup = 0x00000200
	windowsCreateNoWindow        = 0x08000000
	windowsDetachedProcess       = 0x00000008
)

var (
	kernel32DLL              = windows.NewLazySystemDLL("kernel32.dll")
	procFreeConsole          = kernel32DLL.NewProc("FreeConsole")
	procAttachConsole        = kernel32DLL.NewProc("AttachConsole")
	procSetConsoleCtrlHandle = kernel32DLL.NewProc("SetConsoleCtrlHandler")
	procGenConsoleCtrlEvent  = kernel32DLL.NewProc("GenerateConsoleCtrlEvent")
)

// setProcAttributes sets platform-specific process attributes. Creating a new
// hidden console + process group lets Windows console upstreams (like
// llama-server.exe) keep running invisibly while still being able to receive
// CTRL_BREAK_EVENT via AttachConsole during graceful shutdown.
func setProcAttributes(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: windowsCreateNewConsole | windowsCreateNewProcessGroup,
	}
}

func setHelperProcAttributes(cmd *exec.Cmd, creationFlags uint32) {
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: creationFlags,
	}
}

// SendWindowsCtrlBreak detaches from the current console (if any), attaches to
// the target PID's console, disables Ctrl handler for the helper itself, and
// sends CTRL_BREAK_EVENT to that console group. Intended to be run inside a
// short-lived detached helper process so the parent server keeps its console.
func SendWindowsCtrlBreak(pid uint32) error {
	if pid == 0 {
		return fmt.Errorf("invalid pid 0")
	}
	_, _, _ = procFreeConsole.Call()
	r1, _, err := procAttachConsole.Call(uintptr(pid))
	if r1 == 0 {
		return fmt.Errorf("AttachConsole(%d): %w", pid, err)
	}
	// Ignore Ctrl events inside the helper before firing the broadcast.
	_, _, _ = procSetConsoleCtrlHandle.Call(0, 1)
	r2, _, err := procGenConsoleCtrlEvent.Call(uintptr(windows.CTRL_BREAK_EVENT), 0)
	_, _, _ = procFreeConsole.Call()
	if r2 == 0 {
		return fmt.Errorf("GenerateConsoleCtrlEvent(%d): %w", pid, err)
	}
	return nil
}

// sendCtrlBreakViaHelper invokes the running llama-swap binary as a detached
// helper to deliver CTRL_BREAK_EVENT to cmd.Process.Pid. Returns nil if the
// signal was delivered.
func sendCtrlBreakViaHelper(pid int) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	// Avoid invoking `go test` test binaries as helpers because flag.Parse
	// inside the test harness rejects unknown flags.
	lower := strings.ToLower(exe)
	if strings.HasSuffix(lower, ".test.exe") || strings.Contains(lower, "go-build") {
		return fmt.Errorf("skipping ctrl-break helper in test binary")
	}
	helper := exec.Command(exe, "--internal-ctrl-break", strconv.Itoa(pid))
	setHelperProcAttributes(helper, windowsDetachedProcess|windowsCreateNoWindow)
	return helper.Run()
}

// terminateProcessTree requests a graceful shutdown of the whole process tree
// rooted at cmd.Process. For Windows console applications (started with a
// hidden console), we first try delivering CTRL_BREAK_EVENT via a detached
// helper; if that fails (e.g. GUI app or test harness), we fall back to
// `taskkill /t` (WM_CLOSE).
func terminateProcessTree(cmd *exec.Cmd) error {
	if cmd == nil || cmd.Process == nil {
		return nil
	}
	if err := sendCtrlBreakViaHelper(cmd.Process.Pid); err == nil {
		return nil
	}
	return taskkillProcessTree(cmd, false)
}

// killProcessTree force-terminates the whole process tree rooted at cmd.Process
// via `taskkill /f /t`, so any descendant that ignored or outlived the graceful
// request is killed alongside the parent rather than leaked as an orphan.
func killProcessTree(cmd *exec.Cmd) error {
	return taskkillProcessTree(cmd, true)
}

// taskkillProcessTree runs taskkill against cmd.Process.Pid. The /t flag
// terminates the process together with any child processes it started, which is
// the Windows analogue of signalling a Unix process group via its negative PID.
// When force is true the /f flag force-kills; otherwise taskkill requests a
// graceful close.
func taskkillProcessTree(cmd *exec.Cmd, force bool) error {
	if cmd == nil || cmd.Process == nil {
		return nil
	}
	args := make([]string, 0, 4)
	if force {
		args = append(args, "/f")
	}
	args = append(args, "/t", "/pid", fmt.Sprintf("%d", cmd.Process.Pid))
	kill := exec.Command("taskkill", args...)
	setHelperProcAttributes(kill, windowsCreateNoWindow)
	return kill.Run()
}
