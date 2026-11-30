//go:build linux

package hw

import (
	"context"
	"fmt"
	"os"
	"strings"

	"golang.org/x/sys/unix"
)

func runPlatformDoctorChecks(ctx context.Context) []DoctorCheck {
	checks := []DoctorCheck{
		checkLinuxMemlock(),
	}
	if mounts, err := os.ReadFile("/proc/mounts"); err == nil {
		checks = append(checks, checkProcMountsNTFS(string(mounts))...)
	}
	return checks
}

func checkLinuxMemlock() DoctorCheck {
	var lim unix.Rlimit
	if err := unix.Getrlimit(unix.RLIMIT_MEMLOCK, &lim); err != nil {
		return DoctorCheck{
			ID:     "linux_memlock",
			Name:   "Linux RLIMIT_MEMLOCK",
			Status: DoctorWarn,
			Detail: fmt.Sprintf("Could not read RLIMIT_MEMLOCK: %v", err),
		}
	}
	return evalMemlockLimit(lim.Cur, lim.Max, unix.RLIM_INFINITY)
}

func evalMemlockLimit(cur, maxVal, infinity uint64) DoctorCheck {
	if cur == infinity {
		return DoctorCheck{
			ID:     "linux_memlock",
			Name:   "Linux RLIMIT_MEMLOCK",
			Status: DoctorPass,
			Value:  "unlimited",
			Detail: "Locked memory limit is unlimited; --mlock and pinned host buffers work reliably.",
		}
	}
	mb := float64(cur) / (1024 * 1024)
	val := fmt.Sprintf("%.1f MiB (hard max %d)", mb, maxVal)
	if mb < 64 {
		return DoctorCheck{
			ID:             "linux_memlock",
			Name:           "Linux RLIMIT_MEMLOCK",
			Status:         DoctorWarn,
			Value:          val,
			Detail:         "Low RLIMIT_MEMLOCK (< 64 MiB) can cause llama.cpp --mlock or RDMA/pinned buffers to fail.",
			Recommendation: "Set 'ulimit -l unlimited' or configure /etc/security/limits.d/99-memlock.conf.",
		}
	}
	return DoctorCheck{
		ID:     "linux_memlock",
		Name:   "Linux RLIMIT_MEMLOCK",
		Status: DoctorPass,
		Value:  val,
		Detail: "Sufficient RLIMIT_MEMLOCK configured.",
	}
}

func checkProcMountsNTFS(content string) []DoctorCheck {
	var checks []DoctorCheck
	for _, line := range strings.Split(content, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 4 {
			continue
		}
		mountPoint := fields[1]
		fsType := fields[2]
		opts := fields[3]
		if fsType != "ntfs3" && fsType != "ntfs" && fsType != "fuseblk" {
			continue
		}
		if fsType != "ntfs3" {
			continue
		}
		optList := strings.Split(opts, ",")
		isRO := false
		hasPermMap := false
		for _, o := range optList {
			if o == "ro" {
				isRO = true
			}
			if strings.HasPrefix(o, "uid=") || strings.HasPrefix(o, "umask=") || strings.HasPrefix(o, "fmask=") {
				hasPermMap = true
			}
		}
		if isRO {
			checks = append(checks, DoctorCheck{
				ID:             "ntfs3_" + sanitizeID(mountPoint),
				Name:           "NTFS3 Shared Mount (" + mountPoint + ")",
				Status:         DoctorWarn,
				Value:          opts,
				Detail:         "Shared NTFS volume is mounted read-only; SQLite logs, captures, or model cache writes to this drive will fail. Often caused by Windows Fast Startup leaving the NTFS volume dirty.",
				Recommendation: "Disable Windows Fast Startup (hiberboot) or run ntfsfix before remounting rw.",
			})
		} else if !hasPermMap {
			checks = append(checks, DoctorCheck{
				ID:             "ntfs3_" + sanitizeID(mountPoint),
				Name:           "NTFS3 Shared Mount (" + mountPoint + ")",
				Status:         DoctorWarn,
				Value:          opts,
				Detail:         "ntfs3 mount has no uid=/umask= options; non-root processes may hit permission denied.",
				Recommendation: "Mount with uid=1000,gid=1000,umask=022 in /etc/fstab or udisks2.",
			})
		} else {
			checks = append(checks, DoctorCheck{
				ID:     "ntfs3_" + sanitizeID(mountPoint),
				Name:   "NTFS3 Shared Mount (" + mountPoint + ")",
				Status: DoctorPass,
				Value:  "rw, uid/umask set",
				Detail: "Shared NTFS volume is mounted writable with explicit ownership.",
			})
		}
	}
	return checks
}

func sanitizeID(s string) string {
	r := strings.NewReplacer("/", "_", " ", "_", ":", "_")
	return strings.Trim(r.Replace(s), "_")
}
