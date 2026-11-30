//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/signal"
	"syscall"
)

func handleInternalControlFlag() {}

func signalNotify(sigChan chan<- os.Signal) {
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP)
}

func isSIGHUP(sig os.Signal) bool {
	return sig == syscall.SIGHUP
}

func isProcessAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	err := syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}

func sendFallbackOSSignal(pid int, action string) error {
	switch action {
	case "stop":
		return syscall.Kill(pid, syscall.SIGTERM)
	case "reload":
		return syscall.Kill(pid, syscall.SIGHUP)
	case "status":
		if isProcessAlive(pid) {
			return nil
		}
		return fmt.Errorf("process %d is not running", pid)
	default:
		return fmt.Errorf("unknown signal action %q", action)
	}
}
