//go:build windows

package hw

import (
	"context"
	"fmt"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows/registry"
)

type winPerfInfo struct {
	cb                uint32
	commitTotal       uintptr
	commitLimit       uintptr
	commitPeak        uintptr
	physicalTotal     uintptr
	physicalAvailable uintptr
	systemCache       uintptr
	kernelTotal       uintptr
	kernelPaged       uintptr
	kernelNonpaged    uintptr
	pageSize          uintptr
	handleCount       uint32
	processCount      uint32
	threadCount       uint32
}

var (
	modPsapiDoctor               = syscall.NewLazyDLL("psapi.dll")
	procGetPerformanceInfoDoctor = modPsapiDoctor.NewProc("GetPerformanceInfo")
)

func runPlatformDoctorChecks(ctx context.Context) []DoctorCheck {
	return []DoctorCheck{
		checkWindowsFastStartup(),
		checkWindowsCommitMemory(),
	}
}

func checkWindowsFastStartup() DoctorCheck {
	const keyPath = `SYSTEM\CurrentControlSet\Control\Session Manager\Power`
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, keyPath, registry.QUERY_VALUE)
	if err != nil {
		return DoctorCheck{
			ID:     "win_fast_startup",
			Name:   "Windows Fast Startup",
			Status: DoctorInfo,
			Detail: fmt.Sprintf("Could not inspect HiberbootEnabled: %v", err),
		}
	}
	defer k.Close()

	val, _, err := k.GetIntegerValue("HiberbootEnabled")
	if err != nil {
		return DoctorCheck{
			ID:     "win_fast_startup",
			Name:   "Windows Fast Startup",
			Status: DoctorInfo,
			Detail: "HiberbootEnabled registry value not present.",
		}
	}
	if val != 0 {
		return DoctorCheck{
			ID:             "win_fast_startup",
			Name:           "Windows Fast Startup",
			Status:         DoctorWarn,
			Value:          "enabled (HiberbootEnabled=1)",
			Detail:         "Windows Fast Startup is enabled. Dual-booting into Linux after Windows shutdown leaves shared NTFS drives dirty and can persist stale GPU states.",
			Recommendation: "Run 'powercfg /h off' or disable Fast Startup in Control Panel -> Power Options.",
		}
	}
	return DoctorCheck{
		ID:     "win_fast_startup",
		Name:   "Windows Fast Startup",
		Status: DoctorPass,
		Value:  "disabled",
		Detail: "Fast Startup is disabled; clean shutdown for dual-boot and GPU re-initialization.",
	}
}

func checkWindowsCommitMemory() DoctorCheck {
	var pi winPerfInfo
	pi.cb = uint32(unsafe.Sizeof(pi))
	r1, _, _ := procGetPerformanceInfoDoctor.Call(uintptr(unsafe.Pointer(&pi)), uintptr(pi.cb))
	if r1 == 0 || pi.pageSize == 0 || pi.commitLimit == 0 {
		return DoctorCheck{
			ID:     "win_commit_memory",
			Name:   "Windows Commit Charge",
			Status: DoctorInfo,
			Detail: "GetPerformanceInfo unavailable.",
		}
	}
	usedGiB := float64(uint64(pi.commitTotal)*uint64(pi.pageSize)) / (1024 * 1024 * 1024)
	limitGiB := float64(uint64(pi.commitLimit)*uint64(pi.pageSize)) / (1024 * 1024 * 1024)
	pct := (usedGiB / limitGiB) * 100.0
	val := fmt.Sprintf("%.1f / %.1f GiB (%.0f%%)", usedGiB, limitGiB, pct)
	if pct > 85 {
		return DoctorCheck{
			ID:             "win_commit_memory",
			Name:           "Windows Commit Charge",
			Status:         DoctorWarn,
			Value:          val,
			Detail:         "Virtual commit memory usage exceeds 85%; large Vulkan/CPU model allocations may fail with OOM despite free VRAM.",
			Recommendation: "Expand Windows Pagefile on an NVMe SSD or unload idle models.",
		}
	}
	return DoctorCheck{
		ID:     "win_commit_memory",
		Name:   "Windows Commit Charge",
		Status: DoctorPass,
		Value:  val,
		Detail: "Windows virtual commit limit has healthy headroom.",
	}
}
