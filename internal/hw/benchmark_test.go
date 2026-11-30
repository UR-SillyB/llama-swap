package hw

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHardware_RunBenchmark(t *testing.T) {
	snap := validTestSnapshot()
	vram := uint64(24 * 1024 * 1024 * 1024)
	snap.Accelerators = []Accelerator{
		{
			Index:  0,
			Kind:   "gpu",
			Vendor: stringPtr("NVIDIA"),
			Model:  stringPtr("RTX 4090"),
			Memory: AcceleratorMemory{Kind: "dedicated", CapacityBytes: &vram},
		},
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	res, err := RunBenchmark(ctx, BenchmarkOptions{
		Snapshot:       &snap,
		TempDir:        t.TempDir(),
		MemBufferBytes: 1024 * 1024,
		DiskBytes:      2 * 1024 * 1024,
	})
	require.NoError(t, err)
	assert.Positive(t, res.DurationMs)
	assert.Positive(t, res.CPU.Operations)
	assert.Positive(t, res.CPU.GFLOPSEst)
	assert.Positive(t, res.Memory.BandwidthMBps)
	assert.Empty(t, res.Disk.Error)
	assert.Positive(t, res.Disk.WriteMBps)
	assert.Positive(t, res.Disk.ReadMBps)
	assert.Equal(t, "medium", res.InferenceCapacity.Tier)
	assert.Equal(t, vram, res.InferenceCapacity.EffectiveVRAMBytes)
	assert.Greater(t, res.InferenceCapacity.RecommendedMaxQ4B, 25.0)
}

func TestHardware_AssessInferenceCapacityCPUOnly(t *testing.T) {
	snap := validTestSnapshot()
	snap.Memory.CapacityBytes = 32 * 1024 * 1024 * 1024
	snap.Accelerators = nil

	capReport := assessInferenceCapacity(snap)
	assert.Equal(t, "cpu_only", capReport.Tier)
	assert.Equal(t, uint64(0), capReport.EffectiveVRAMBytes)
	assert.Greater(t, capReport.RecommendedMaxQ4B, 20.0)
}
