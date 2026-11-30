package monitor

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNvidiaExtrasAndComputeProcsParsing(t *testing.T) {
	csv := `0, GPU-1234, 2100, 9501, 2520, 9751, P2, 0x0000000000000001
1, GPU-5678, 1200, 5000, 1710, 7000, P0, 0x0000000000000004`

	extras := ParseNvidiaExtrasCSV(csv)
	require.Len(t, extras, 2)

	assert.Equal(t, 2100.0, extras[0].ClockSM)
	assert.Equal(t, 9501.0, extras[0].ClockMem)
	assert.Equal(t, "P2", extras[0].PState)
	assert.False(t, extras[0].IsThrottled, "GpuIdle bit alone is benign")

	assert.True(t, extras[1].IsThrottled, "SwPowerCap (0x4) is real throttling")
	assert.Equal(t, "0x0000000000000004", extras[1].ThrottleReasons)

	appsCSV := `GPU-1234, 4242, /usr/bin/llama-server, 8192
GPU-1234, 9999, /usr/bin/comfyui, 4096`
	procs := ParseNvidiaComputeAppsCSV(appsCSV)
	require.Len(t, procs, 2)
	assert.Equal(t, 4242, procs[0].PID)
	assert.Equal(t, 8192.0, procs[0].UsedMiB)
	assert.Equal(t, "/usr/bin/comfyui", procs[1].Name)
}
