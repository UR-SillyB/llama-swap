package hw

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/disk"
)

// BenchmarkOptions configures a machine performance check. Zero values use safe
// defaults that finish within ~1 second without excessive memory or disk I/O.
type BenchmarkOptions struct {
	DetectorVersion string
	Snapshot        *HardwareSnapshot
	TempDir         string
	MemBufferBytes  int
	DiskBytes       int
}

// MachineBenchmark holds hardware readiness and synthetic performance check
// results for the host running llama-swap.
type MachineBenchmark struct {
	CompletedAt       time.Time               `json:"completed_at"`
	DurationMs        int64                   `json:"duration_ms"`
	Hardware          HardwareSnapshot        `json:"hardware"`
	CPU               CPUBenchmarkResult      `json:"cpu"`
	Memory            MemoryBenchmarkResult   `json:"memory"`
	Disk              DiskBenchmarkResult     `json:"disk"`
	InferenceCapacity InferenceCapacityReport `json:"inference_capacity"`
}

type CPUBenchmarkResult struct {
	Threads    int     `json:"threads"`
	DurationMs int64   `json:"duration_ms"`
	GFLOPSEst  float64 `json:"gflops_estimate"`
	Operations int64   `json:"operations"`
}

type MemoryBenchmarkResult struct {
	BufferBytes   int     `json:"buffer_bytes"`
	DurationMs    int64   `json:"duration_ms"`
	BandwidthMBps float64 `json:"bandwidth_mb_s"`
	BandwidthGBps float64 `json:"bandwidth_gb_s"`
}

type DiskBenchmarkResult struct {
	Dir        string  `json:"dir"`
	TestBytes  int     `json:"test_bytes"`
	WriteMBps  float64 `json:"write_mb_s"`
	ReadMBps   float64 `json:"read_mb_s"`
	FreeBytes  uint64  `json:"free_bytes,omitempty"`
	TotalBytes uint64  `json:"total_bytes,omitempty"`
	Error      string  `json:"error,omitempty"`
}

type InferenceCapacityReport struct {
	Tier               string  `json:"tier"`
	EffectiveVRAMBytes uint64  `json:"effective_vram_bytes"`
	DedicatedVRAMBytes uint64  `json:"dedicated_vram_bytes"`
	UnifiedMemoryBytes uint64  `json:"unified_memory_bytes"`
	SystemRAMBytes     uint64  `json:"system_ram_bytes"`
	RecommendedMaxQ4B  float64 `json:"recommended_max_q4_b"`
	RecommendedMaxQ8B  float64 `json:"recommended_max_q8_b"`
	Summary            string  `json:"summary"`
}

// RunBenchmark measures CPU multi-core compute, memory copy bandwidth, and
// temporary-directory sequential disk I/O alongside the host's HardwareSnapshot
// and estimated local LLM capacity.
func RunBenchmark(ctx context.Context, opts BenchmarkOptions) (MachineBenchmark, error) {
	start := time.Now()
	if err := ctx.Err(); err != nil {
		return MachineBenchmark{}, err
	}

	version := opts.DetectorVersion
	if version == "" {
		version = "0"
	}

	var snap HardwareSnapshot
	if opts.Snapshot != nil {
		snap = *opts.Snapshot
	} else {
		var err error
		snap, err = Detect(ctx, version)
		if err != nil {
			return MachineBenchmark{}, fmt.Errorf("detect hardware: %w", err)
		}
	}

	cpuRes, err := benchmarkCPU(ctx)
	if err != nil {
		return MachineBenchmark{}, err
	}

	memBytes := opts.MemBufferBytes
	if memBytes <= 0 {
		memBytes = 16 * 1024 * 1024
	}
	memRes, err := benchmarkMemory(ctx, memBytes)
	if err != nil {
		return MachineBenchmark{}, err
	}

	diskBytes := opts.DiskBytes
	if diskBytes <= 0 {
		diskBytes = 16 * 1024 * 1024
	}
	diskRes, err := benchmarkDisk(ctx, opts.TempDir, diskBytes)
	if err != nil {
		return MachineBenchmark{}, err
	}

	return MachineBenchmark{
		CompletedAt:       time.Now().UTC(),
		DurationMs:        max(1, time.Since(start).Milliseconds()),
		Hardware:          snap,
		CPU:               cpuRes,
		Memory:            memRes,
		Disk:              diskRes,
		InferenceCapacity: assessInferenceCapacity(snap),
	}, nil
}

func benchmarkCPU(ctx context.Context) (CPUBenchmarkResult, error) {
	threads := max(1, runtime.GOMAXPROCS(0))
	const batchOps = 2_000_000
	const targetDuration = 200 * time.Millisecond

	start := time.Now()
	var totalOps int64
	var mu sync.Mutex
	var wg sync.WaitGroup

	for t := 0; t < threads; t++ {
		wg.Add(1)
		go func(seed int) {
			defer wg.Done()
			x := float64(seed+1) * 0.125
			y := 1.0000001
			z := 0.9999999
			var ops int64
			for time.Since(start) < targetDuration {
				if ctx.Err() != nil {
					break
				}
				// Two floating-point ops per inner step (mul + add).
				for i := 0; i < batchOps; i++ {
					x = x*y + z
					if x > 1e6 {
						x *= 1e-6
					}
				}
				ops += batchOps * 2
			}
			// Keep x observable to avoid dead-code elimination.
			if x == -123456789 {
				ops++
			}
			mu.Lock()
			totalOps += ops
			mu.Unlock()
		}(t)
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return CPUBenchmarkResult{}, err
	}

	elapsed := time.Since(start)
	if elapsed <= 0 {
		elapsed = time.Millisecond
	}
	gflops := float64(totalOps) / elapsed.Seconds() / 1e9
	return CPUBenchmarkResult{
		Threads:    threads,
		DurationMs: max(1, elapsed.Milliseconds()),
		GFLOPSEst:  gflops,
		Operations: totalOps,
	}, nil
}

func benchmarkMemory(ctx context.Context, bufBytes int) (MemoryBenchmarkResult, error) {
	if bufBytes < 4096 {
		bufBytes = 4096
	}
	src := make([]byte, bufBytes)
	dst := make([]byte, bufBytes)
	for i := 0; i < len(src); i += 4096 {
		src[i] = byte(i)
	}

	start := time.Now()
	const targetDuration = 200 * time.Millisecond
	var copiedBytes int64
	for {
		if err := ctx.Err(); err != nil {
			return MemoryBenchmarkResult{}, err
		}
		copy(dst, src)
		// Count read + write traffic across copy.
		copiedBytes += int64(bufBytes) * 2
		if time.Since(start) >= targetDuration && copiedBytes > 0 {
			break
		}
	}
	elapsed := time.Since(start)
	if elapsed <= 0 {
		elapsed = time.Millisecond
	}
	mbps := (float64(copiedBytes) / (1024 * 1024)) / elapsed.Seconds()
	return MemoryBenchmarkResult{
		BufferBytes:   bufBytes,
		DurationMs:    max(1, elapsed.Milliseconds()),
		BandwidthMBps: mbps,
		BandwidthGBps: mbps / 1024.0,
	}, nil
}

func benchmarkDisk(ctx context.Context, dir string, testBytes int) (DiskBenchmarkResult, error) {
	if dir == "" {
		dir = os.TempDir()
	}
	res := DiskBenchmarkResult{
		Dir:       dir,
		TestBytes: testBytes,
	}
	if du, err := disk.UsageWithContext(ctx, dir); err == nil && du != nil {
		res.FreeBytes = du.Free
		res.TotalBytes = du.Total
		// Keep a large margin on small tmpfs/containers.
		if du.Free > 0 && uint64(testBytes) > du.Free/4 {
			if capBytes := int(du.Free / 8); capBytes >= 1024*1024 {
				testBytes = capBytes
				res.TestBytes = testBytes
			}
		}
	}
	if err := ctx.Err(); err != nil {
		return DiskBenchmarkResult{}, err
	}

	f, err := os.CreateTemp(dir, "llama-swap-bench-*.tmp")
	if err != nil {
		res.Error = fmt.Sprintf("create temp file: %v", err)
		return res, nil
	}
	path := f.Name()
	defer os.Remove(path)

	chunkSize := 1024 * 1024
	if testBytes < chunkSize {
		chunkSize = testBytes
	}
	chunk := make([]byte, chunkSize)
	for i := range chunk {
		chunk[i] = byte(i*31 + 7)
	}

	writeStart := time.Now()
	written := 0
	for written < testBytes {
		if err := ctx.Err(); err != nil {
			_ = f.Close()
			return DiskBenchmarkResult{}, err
		}
		n := min(chunkSize, testBytes-written)
		if _, err := f.Write(chunk[:n]); err != nil {
			_ = f.Close()
			res.Error = fmt.Sprintf("write benchmark: %v", err)
			return res, nil
		}
		written += n
	}
	_ = f.Sync()
	writeElapsed := time.Since(writeStart)
	if writeElapsed <= 0 {
		writeElapsed = time.Millisecond
	}
	res.WriteMBps = (float64(written) / (1024 * 1024)) / writeElapsed.Seconds()

	if _, err := f.Seek(0, 0); err != nil {
		_ = f.Close()
		res.Error = fmt.Sprintf("seek benchmark: %v", err)
		return res, nil
	}

	readBuf := make([]byte, chunkSize)
	readStart := time.Now()
	totalRead := 0
	for totalRead < written {
		if err := ctx.Err(); err != nil {
			_ = f.Close()
			return DiskBenchmarkResult{}, err
		}
		n, err := f.Read(readBuf)
		totalRead += n
		if err != nil {
			break
		}
	}
	_ = f.Close()
	readElapsed := time.Since(readStart)
	if readElapsed <= 0 {
		readElapsed = time.Millisecond
	}
	if totalRead > 0 {
		res.ReadMBps = (float64(totalRead) / (1024 * 1024)) / readElapsed.Seconds()
	}
	return res, nil
}

func assessInferenceCapacity(snap HardwareSnapshot) InferenceCapacityReport {
	var dedicated, unified uint64
	for _, acc := range snap.Accelerators {
		if acc.Memory.CapacityBytes == nil {
			continue
		}
		switch acc.Memory.Kind {
		case "dedicated":
			dedicated += *acc.Memory.CapacityBytes
		case "unified":
			if *acc.Memory.CapacityBytes > unified {
				unified = *acc.Memory.CapacityBytes
			}
		}
	}

	effective := dedicated
	if effective == 0 && unified > 0 {
		// Leave headroom for the OS on unified-memory machines.
		effective = uint64(float64(unified) * 0.75)
	}

	ramBytes := snap.Memory.CapacityBytes
	pool := effective
	if pool == 0 {
		pool = uint64(float64(ramBytes) * 0.75)
	}

	const gib = 1024.0 * 1024.0 * 1024.0
	poolGiB := float64(pool) / gib
	// Approximate 0.72 GiB per 1B params for Q4_K_M + KV cache, 1.25 GiB for Q8_0.
	maxQ4 := poolGiB / 0.72
	maxQ8 := poolGiB / 1.25

	var tier, summary string
	switch {
	case effective == 0:
		tier = "cpu_only"
		summary = fmt.Sprintf("No dedicated/unified GPU VRAM detected; CPU inference uses up to ~%.1f GiB system RAM (up to ~%.0fB Q4 models).", poolGiB, maxQ4)
	case poolGiB >= 40:
		tier = "high"
		summary = fmt.Sprintf("%.1f GiB effective accelerator memory detected; suitable for large 30B-70B+ quantized models.", poolGiB)
	case poolGiB >= 14:
		tier = "medium"
		summary = fmt.Sprintf("%.1f GiB effective accelerator memory detected; suitable for 7B-24B quantized models.", poolGiB)
	default:
		tier = "entry"
		summary = fmt.Sprintf("%.1f GiB effective accelerator memory detected; best suited for 1B-8B quantized models.", poolGiB)
	}

	return InferenceCapacityReport{
		Tier:               tier,
		EffectiveVRAMBytes: effective,
		DedicatedVRAMBytes: dedicated,
		UnifiedMemoryBytes: unified,
		SystemRAMBytes:     ramBytes,
		RecommendedMaxQ4B:  maxQ4,
		RecommendedMaxQ8B:  maxQ8,
		Summary:            summary,
	}
}
