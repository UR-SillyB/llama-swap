package monitor

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNvidiaExtrasAndComputeProcsParsing(t *testing.T) {
	csv := `0, GPU-1234, 2100, 9501, 2520, 9751, P2, 0x0000000000000001
1, GPU-5678, 1200, 5000, 1710, 7000, P0, 0x0000000000000004
2, GPU-9012, 2895, 13801, 3105, 14001, P1, 0x0000000000000400
3, GPU-3456, 1800, 9000, 2520, 9751, P0, 0x0000000000000040`

	extras := ParseNvidiaExtrasCSV(csv)
	require.Len(t, extras, 4)

	assert.Equal(t, 2100.0, extras[0].ClockSM)
	assert.Equal(t, 9501.0, extras[0].ClockMem)
	assert.Equal(t, "P2", extras[0].PState)
	assert.False(t, extras[0].IsThrottled, "GpuIdle (0x1) is benign")

	assert.False(t, extras[1].IsThrottled, "SwPowerCap (0x4) is normal boost power limit, not abnormal throttling")
	assert.Equal(t, "0x0000000000000004", extras[1].ThrottleReasons)

	assert.False(t, extras[2].IsThrottled, "Reliability/VRel (0x400) is normal boost ceiling")
	assert.True(t, extras[3].IsThrottled, "HW Thermal Slowdown (0x40) is real abnormal throttling")

	appsCSV := `GPU-1234, 4242, /usr/bin/llama-server, 8192
GPU-1234, 9999, /usr/bin/comfyui, 4096`
	procs := ParseNvidiaComputeAppsCSV(appsCSV)
	require.Len(t, procs, 2)
	assert.Equal(t, 4242, procs[0].PID)
	assert.Equal(t, 8192.0, procs[0].UsedMiB)
	assert.Equal(t, "/usr/bin/comfyui", procs[1].Name)
}
