//go:build windows

package main

import (
	"fmt"
	"os"
	"os/signal"
	"strconv"
	"syscall"

	"github.com/mostlygeek/llama-swap/internal/process"
	"golang.org/x/sys/windows"
)

const windowsStillActive = 259

func handleInternalControlFlag() {
	if len(os.Args) == 3 && os.Args[1] == "--internal-ctrl-break" {
		pid, err := strconv.ParseUint(os.Args[2], 10, 32)
		if err != nil {
			os.Exit(2)
		}
		if err := process.SendWindowsCtrlBreak(uint32(pid)); err != nil {
			os.Exit(1)
		}
		os.Exit(0)
	}
}

func signalNotify(sigChan chan<- os.Signal) {
	signal.Notify(sigChan, os.Interrupt, syscall.SIGTERM)
}

func isSIGHUP(os.Signal) bool {
	return false
}

func isProcessAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)

	var exitCode uint32
	if err := windows.GetExitCodeProcess(h, &exitCode); err != nil {
		return false
	}
	return exitCode == windowsStillActive
}

func sendFallbackOSSignal(pid int, action string) error {
	if action == "status" {
		if isProcessAlive(pid) {
			return nil
		}
		return fmt.Errorf("process %d is not running", pid)
	}
	return fmt.Errorf("control file not found for pid %d; start llama-swap with -pid-file to use -signal %s on Windows", pid, action)
}
