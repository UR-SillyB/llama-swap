package hw

import (
	"context"
	"fmt"
	"net"
	"os"
	"runtime"
	"strings"
	"time"

	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/mem"
)

type DoctorStatus string

const (
	DoctorPass DoctorStatus = "pass"
	DoctorWarn DoctorStatus = "warn"
	DoctorFail DoctorStatus = "fail"
	DoctorInfo DoctorStatus = "info"
)

type DoctorCheck struct {
	ID             string       `json:"id"`
	Name           string       `json:"name"`
	Status         DoctorStatus `json:"status"`
	Detail         string       `json:"detail"`
	Value          string       `json:"value,omitempty"`
	Recommendation string       `json:"recommendation,omitempty"`
}

type DoctorSummary struct {
	Pass int `json:"pass"`
	Warn int `json:"warn"`
	Fail int `json:"fail"`
	Info int `json:"info"`
}

type DoctorReport struct {
	Timestamp time.Time     `json:"timestamp"`
	OS        string        `json:"os"`
	Arch      string        `json:"arch"`
	Hostname  string        `json:"hostname"`
	Checks    []DoctorCheck `json:"checks"`
	Summary   DoctorSummary `json:"summary"`
}

type DoctorOptions struct {
	ListenAddr string
	CheckPath  string
}

// RunDoctor performs cross-platform readiness and diagnostic checks for
// running llama-swap and local LLM inference engines on Windows, Linux, or macOS.
func RunDoctor(ctx context.Context, opts DoctorOptions) *DoctorReport {
	hostname, _ := os.Hostname()
	report := &DoctorReport{
		Timestamp: time.Now().UTC(),
		OS:        runtime.GOOS,
		Arch:      runtime.GOARCH,
		Hostname:  hostname,
		Checks:    []DoctorCheck{},
	}

	report.add(checkRAM(ctx))
	report.add(checkSwap(ctx))
	report.add(checkDiskSpace(ctx, opts.CheckPath))
	if strings.TrimSpace(opts.ListenAddr) != "" {
		report.add(checkListenPort(ctx, opts.ListenAddr))
	}
	report.add(runPlatformDoctorChecks(ctx)...)

	return report
}

func (r *DoctorReport) add(checks ...DoctorCheck) {
	for _, c := range checks {
		r.Checks = append(r.Checks, c)
		switch c.Status {
		case DoctorPass:
			r.Summary.Pass++
		case DoctorWarn:
			r.Summary.Warn++
		case DoctorFail:
			r.Summary.Fail++
		default:
			r.Summary.Info++
		}
	}
}

func checkRAM(ctx context.Context) DoctorCheck {
	vm, err := mem.VirtualMemoryWithContext(ctx)
	if err != nil {
		return DoctorCheck{
			ID:     "ram",
			Name:   "Physical Memory (RAM)",
			Status: DoctorWarn,
			Detail: fmt.Sprintf("Failed to read system RAM: %v", err),
		}
	}
	totalGiB := float64(vm.Total) / (1024 * 1024 * 1024)
	availGiB := float64(vm.Available) / (1024 * 1024 * 1024)
	val := fmt.Sprintf("%.1f GiB total (%.1f GiB available)", totalGiB, availGiB)
	if totalGiB < 8 {
		return DoctorCheck{
			ID:             "ram",
			Name:           "Physical Memory (RAM)",
			Status:         DoctorFail,
			Value:          val,
			Detail:         "Less than 8 GiB system RAM detected; loading larger models or Vulkan/CUDA host staging may OOM.",
			Recommendation: "Use smaller quantizations (e.g., Q4_K_M <= 3B-4B) or add physical RAM.",
		}
	}
	if totalGiB < 16 {
		return DoctorCheck{
			ID:             "ram",
			Name:           "Physical Memory (RAM)",
			Status:         DoctorWarn,
			Value:          val,
			Detail:         "Less than 16 GiB RAM limits CPU offload and concurrent model weights in page cache.",
			Recommendation: "Keep one model loaded at a time (use default exclusive groups) or add RAM.",
		}
	}
	return DoctorCheck{
		ID:     "ram",
		Name:   "Physical Memory (RAM)",
		Status: DoctorPass,
		Value:  val,
		Detail: "Sufficient host RAM for model weights and KV cache paging.",
	}
}

func checkSwap(ctx context.Context) DoctorCheck {
	swap, err := mem.SwapMemoryWithContext(ctx)
	if err != nil {
		return DoctorCheck{
			ID:     "swap",
			Name:   "Swap / Pagefile",
			Status: DoctorInfo,
			Detail: fmt.Sprintf("Swap information unavailable: %v", err),
		}
	}
	totalGiB := float64(swap.Total) / (1024 * 1024 * 1024)
	usedPct := swap.UsedPercent
	name := "Swap Space"
	if runtime.GOOS == "windows" {
		name = "Virtual Pagefile"
	}
	if swap.Total == 0 {
		return DoctorCheck{
			ID:             "swap",
			Name:           name,
			Status:         DoctorWarn,
			Value:          "0 GiB",
			Detail:         "No swap/pagefile configured; sudden allocation spikes during model load can fail or OOM-kill processes.",
			Recommendation: "Configure at least 8-16 GiB swap or Windows system-managed pagefile.",
		}
	}
	val := fmt.Sprintf("%.1f GiB total (%.0f%% used)", totalGiB, usedPct)
	if usedPct > 85 {
		return DoctorCheck{
			ID:             "swap",
			Name:           name,
			Status:         DoctorWarn,
			Value:          val,
			Detail:         "Swap/pagefile usage exceeds 85%; system may thrash when swapping model weights.",
			Recommendation: "Unload idle models, reduce batch/context size, or expand pagefile.",
		}
	}
	return DoctorCheck{
		ID:     "swap",
		Name:   name,
		Status: DoctorPass,
		Value:  val,
		Detail: "Healthy swap/pagefile headroom available.",
	}
}

func checkDiskSpace(ctx context.Context, path string) DoctorCheck {
	if strings.TrimSpace(path) == "" {
		if cwd, err := os.Getwd(); err == nil {
			path = cwd
		} else {
			path = "/"
		}
	}
	usage, err := disk.UsageWithContext(ctx, path)
	if err != nil {
		return DoctorCheck{
			ID:     "disk_space",
			Name:   "Disk Free Space",
			Status: DoctorWarn,
			Detail: fmt.Sprintf("Unable to check disk space for %s: %v", path, err),
		}
	}
	freeGiB := float64(usage.Free) / (1024 * 1024 * 1024)
	val := fmt.Sprintf("%.1f GiB free on %s (%.1f%% used)", freeGiB, usage.Path, usage.UsedPercent)
	if freeGiB < 5 {
		return DoctorCheck{
			ID:             "disk_space",
			Name:           "Disk Free Space",
			Status:         DoctorFail,
			Value:          val,
			Detail:         "Critically low free disk space (< 5 GiB); SQLite WAL writes or temp artifacts may fail.",
			Recommendation: "Free up disk space or move store/model directories to a larger volume.",
		}
	}
	if freeGiB < 20 {
		return DoctorCheck{
			ID:             "disk_space",
			Name:           "Disk Free Space",
			Status:         DoctorWarn,
			Value:          val,
			Detail:         "Low free disk space (< 20 GiB); little room left for additional GGUF weights or captures.",
			Recommendation: "Clean unused captures or temporary model files.",
		}
	}
	return DoctorCheck{
		ID:     "disk_space",
		Name:   "Disk Free Space",
		Status: DoctorPass,
		Value:  val,
		Detail: "Adequate free disk space.",
	}
}

func checkListenPort(ctx context.Context, addr string) DoctorCheck {
	lc := net.ListenConfig{}
	ln, err := lc.Listen(ctx, "tcp", addr)
	if err != nil {
		return DoctorCheck{
			ID:     "listen_port",
			Name:   "Listen Port Availability",
			Status: DoctorInfo,
			Value:  addr,
			Detail: fmt.Sprintf("Address %s is currently bound (expected if llama-swap is already running here): %v", addr, err),
		}
	}
	_ = ln.Close()
	return DoctorCheck{
		ID:     "listen_port",
		Name:   "Listen Port Availability",
		Status: DoctorPass,
		Value:  addr,
		Detail: fmt.Sprintf("Port %s is free and ready to bind.", addr),
	}
}
