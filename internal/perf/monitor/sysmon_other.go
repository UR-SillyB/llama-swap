//go:build !windows

package monitor

func readWindowsCommitMemory() (usedBytes, limitBytes uint64, ok bool) {
	return 0, 0, false
}
