//go:build !linux && !windows

package hw

import (
	"context"
	"runtime"
)

func runPlatformDoctorChecks(ctx context.Context) []DoctorCheck {
	if runtime.GOOS == "darwin" {
		return []DoctorCheck{
			{
				ID:     "macos_unified_mem",
				Name:   "macOS Unified Memory",
				Status: DoctorInfo,
				Value:  runtime.GOARCH,
				Detail: "Apple Silicon shares host RAM with Metal GPU; leave at least 4-8 GiB headroom for macOS.",
			},
		}
	}
	return nil
}
