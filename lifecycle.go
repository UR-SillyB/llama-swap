package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type controlInfo struct {
	PID       int    `json:"pid"`
	URL       string `json:"url"`
	Token     string `json:"token"`
	StartedAt string `json:"started_at"`
}

func controlFilePath(pidPath string) string {
	return pidPath + ".ctl"
}

func instanceLockPath(pidPath, listenAddr string) string {
	pidPath = strings.TrimSpace(pidPath)
	if pidPath != "" {
		return pidPath + ".lock"
	}
	sum := sha256.Sum256([]byte(strings.TrimSpace(listenAddr)))
	return filepath.Join(os.TempDir(), fmt.Sprintf("llama-swap-%x.lock", sum[:8]))
}

// acquireInstanceLock obtains an OS-level exclusive lock before the server opens
// databases, starts monitors, or binds sockets.
func acquireInstanceLock(pidPath, listenAddr string) (func(), error) {
	return acquireFileLock(instanceLockPath(pidPath, listenAddr))
}

func controlServerAlive(pidPath string) bool {
	ctlRaw, err := os.ReadFile(controlFilePath(pidPath))
	if err != nil {
		return false
	}
	var info controlInfo
	if err := json.Unmarshal(ctlRaw, &info); err != nil || info.URL == "" || info.Token == "" {
		return false
	}
	client := &http.Client{Timeout: time.Second}
	req, err := http.NewRequest(http.MethodGet, info.URL+"/status", nil)
	if err != nil {
		return false
	}
	req.Header.Set("Authorization", "Bearer "+info.Token)
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	_ = resp.Body.Close()
	return resp.StatusCode < 400
}

func readPIDFile(pidPath string) (int, error) {
	data, err := os.ReadFile(pidPath)
	if err != nil {
		return 0, err
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(data)))
	if err != nil || pid <= 0 {
		return 0, fmt.Errorf("invalid pid file %q", pidPath)
	}
	return pid, nil
}

func generateControlToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

// setupLifecycleControl writes the PID file, starts a loopback-only control
// HTTP server, and records its connection details in <pidPath>.ctl so
// `-signal stop|reload|status` works identically on Windows and Linux.
func setupLifecycleControl(
	pidPath string,
	onStatus func() any,
	onReload func() error,
	onStop func(),
) (func(), error) {
	return setupLifecycleControlWithLock(pidPath, false, onStatus, onReload, onStop)
}

func setupLifecycleControlWithLock(
	pidPath string,
	lockAlreadyHeld bool,
	onStatus func() any,
	onReload func() error,
	onStop func(),
) (func(), error) {
	pidPath = strings.TrimSpace(pidPath)
	if pidPath == "" {
		return func() {}, nil
	}

	releaseLock := func() {}
	if !lockAlreadyHeld {
		var err error
		releaseLock, err = acquireFileLock(instanceLockPath(pidPath, ""))
		if err != nil {
			return nil, err
		}
	}

	if existingPID, err := readPIDFile(pidPath); err == nil && isProcessAlive(existingPID) {
		if existingPID != os.Getpid() || controlServerAlive(pidPath) {
			releaseLock()
			return nil, fmt.Errorf("llama-swap is already running (pid %d)", existingPID)
		}
	}

	if dir := filepath.Dir(pidPath); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, fmt.Errorf("create pid directory: %w", err)
		}
	}

	token, err := generateControlToken()
	if err != nil {
		return nil, fmt.Errorf("generate control token: %w", err)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("listen loopback control socket: %w", err)
	}

	mux := http.NewServeMux()
	auth := func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer "+token {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			next(w, r)
		}
	}
	mux.HandleFunc("GET /status", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(onStatus())
	}))
	mux.HandleFunc("POST /reload", auth(func(w http.ResponseWriter, r *http.Request) {
		if onReload == nil {
			http.Error(w, "reload unavailable", http.StatusNotImplemented)
			return
		}
		if err := onReload(); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"reloaded"}`))
	}))
	mux.HandleFunc("POST /stop", auth(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte(`{"status":"stopping"}`))
		if onStop != nil {
			go onStop()
		}
	}))

	ctlSrv := &http.Server{Handler: mux}
	go func() {
		if err := ctlSrv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			// Control listener failed unexpectedly; main server continues running.
		}
	}()

	ctlPath := controlFilePath(pidPath)
	ctlData, err := json.Marshal(controlInfo{
		PID:       os.Getpid(),
		URL:       "http://" + ln.Addr().String(),
		Token:     token,
		StartedAt: time.Now().UTC().Format(time.RFC3339),
	})
	if err != nil {
		_ = ctlSrv.Close()
		releaseLock()
		return nil, err
	}
	if err := os.WriteFile(ctlPath, ctlData, 0o600); err != nil {
		_ = ctlSrv.Close()
		releaseLock()
		return nil, fmt.Errorf("write control file: %w", err)
	}
	if err := os.WriteFile(pidPath, []byte(strconv.Itoa(os.Getpid())+"\n"), 0o644); err != nil {
		_ = os.Remove(ctlPath)
		_ = ctlSrv.Close()
		releaseLock()
		return nil, fmt.Errorf("write pid file: %w", err)
	}

	cleanup := func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = ctlSrv.Shutdown(ctx)
		_ = os.Remove(ctlPath)
		if curPID, err := readPIDFile(pidPath); err == nil && curPID == os.Getpid() {
			_ = os.Remove(pidPath)
		}
		releaseLock()
	}
	return cleanup, nil
}

func runSignalCommand(pidPath, action string, out io.Writer) int {
	action = strings.ToLower(strings.TrimSpace(action))
	switch action {
	case "stop", "reload", "status":
	default:
		fmt.Fprintf(out, "invalid -signal %q: must be stop, reload, or status\n", action)
		return 1
	}

	pidPath = strings.TrimSpace(pidPath)
	if pidPath == "" {
		fmt.Fprintln(out, "-signal requires -pid-file")
		return 1
	}

	pid, pidErr := readPIDFile(pidPath)
	ctlRaw, ctlErr := os.ReadFile(controlFilePath(pidPath))
	if ctlErr == nil {
		var info controlInfo
		if err := json.Unmarshal(ctlRaw, &info); err == nil && info.URL != "" && info.Token != "" {
			if code, handled := sendControlHTTP(info, action, out); handled {
				return code
			}
			if pidErr == nil && !isProcessAlive(pid) {
				fmt.Fprintf(out, "llama-swap (pid %d) is not running\n", pid)
				return 1
			}
		}
	}

	if pidErr != nil {
		fmt.Fprintf(out, "failed to read pid file %q: %v\n", pidPath, pidErr)
		return 1
	}

	if err := sendFallbackOSSignal(pid, action); err != nil {
		fmt.Fprintf(out, "signal %s failed: %v\n", action, err)
		return 1
	}

	if action == "stop" {
		if !waitForProcessExit(pid, shutdownTimeout+5*time.Second) {
			fmt.Fprintf(out, "sent stop signal to pid %d, still shutting down\n", pid)
			return 0
		}
		fmt.Fprintf(out, "stopped llama-swap (pid %d)\n", pid)
		return 0
	}
	if action == "status" {
		fmt.Fprintf(out, "llama-swap is running (pid %d)\n", pid)
		return 0
	}
	fmt.Fprintf(out, "sent %s signal to llama-swap (pid %d)\n", action, pid)
	return 0
}

func sendControlHTTP(info controlInfo, action string, out io.Writer) (int, bool) {
	method := http.MethodPost
	path := "/" + action
	if action == "status" {
		method = http.MethodGet
	}

	client := &http.Client{Timeout: 10 * time.Second}
	req, err := http.NewRequest(method, info.URL+path, nil)
	if err != nil {
		return 1, false
	}
	req.Header.Set("Authorization", "Bearer "+info.Token)
	resp, err := client.Do(req)
	if err != nil {
		return 1, false
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(resp.Body, 16*1024))
	if resp.StatusCode >= 400 {
		fmt.Fprintf(out, "control %s failed (%d): %s\n", action, resp.StatusCode, strings.TrimSpace(string(body)))
		return 1, true
	}

	if action == "stop" {
		if info.PID > 0 && !waitForProcessExit(info.PID, shutdownTimeout+5*time.Second) {
			fmt.Fprintf(out, "graceful stop requested for pid %d, waiting exceeded timeout\n", info.PID)
			return 1, true
		}
		fmt.Fprintf(out, "gracefully stopped llama-swap (pid %d)\n", info.PID)
		return 0, true
	}

	if len(body) > 0 {
		fmt.Fprintf(out, "%s\n", strings.TrimSpace(string(body)))
	} else {
		fmt.Fprintf(out, "%s ok\n", action)
	}
	return 0, true
}

func waitForProcessExit(pid int, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if !isProcessAlive(pid) {
			return true
		}
		time.Sleep(100 * time.Millisecond)
	}
	return !isProcessAlive(pid)
}
