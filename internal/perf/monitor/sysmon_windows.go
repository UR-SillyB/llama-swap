//go:build windows

package monitor

import (
	"syscall"
	"unsafe"
)

type performanceInformation struct {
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
	modPsapi               = syscall.NewLazyDLL("psapi.dll")
	procGetPerformanceInfo = modPsapi.NewProc("GetPerformanceInfo")
)

func readWindowsCommitMemory() (usedBytes, limitBytes uint64, ok bool) {
	var pi performanceInformation
	pi.cb = uint32(unsafe.Sizeof(pi))
	r1, _, _ := procGetPerformanceInfo.Call(uintptr(unsafe.Pointer(&pi)), uintptr(pi.cb))
	if r1 == 0 || pi.pageSize == 0 || pi.commitLimit == 0 {
		return 0, 0, false
	}
	return uint64(pi.commitTotal) * uint64(pi.pageSize), uint64(pi.commitLimit) * uint64(pi.pageSize), true
}
