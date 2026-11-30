package server

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"runtime"
	"sort"
	"time"

	"github.com/mostlygeek/llama-swap/internal/perf"
	"github.com/mostlygeek/llama-swap/internal/perf/monitor"
	"github.com/mostlygeek/llama-swap/internal/process"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
	gopsproc "github.com/shirou/gopsutil/v4/process"
)

type apiPerfSnapshotMetric struct {
	Device string  `json:"device"`
	Metric string  `json:"metric"`
	Value  float64 `json:"value"`
	Unit   string  `json:"unit"`
	Source string  `json:"source"`
	TimeMs int64   `json:"time_ms"`
}

type apiPerfSnapshotResponse struct {
	Enabled         bool                    `json:"enabled"`
	Now             int64                   `json:"now"`
	Devices         []apiPerfDev            `json:"devices"`
	Metrics         []apiPerfSnapshotMetric `json:"metrics"`
	WaitingForModel []string                `json:"waitingForModel,omitempty"`
}

// handleAPIPerformanceSnapshot serves the current point-in-time performance
// readings across all devices.
func (s *Server) handleAPIPerformanceSnapshot(w http.ResponseWriter, r *http.Request) {
	if !s.perfAvailable() {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]bool{"enabled": false})
		return
	}
	metrics, err := s.perf.Snapshot(r.Context())
	if err != nil {
		swaputil.SendResponse(w, r, http.StatusServiceUnavailable, err.Error())
		return
	}

	devMap := make(map[string]apiPerfDev)
	out := make([]apiPerfSnapshotMetric, 0, len(metrics))
	for _, m := range metrics {
		d := m.Device()
		devMap[d.ID] = apiPerfDev{ID: d.ID, Kind: string(d.Kind), Index: d.Index, Name: d.Name}
		out = append(out, apiPerfSnapshotMetric{
			Device: d.ID,
			Metric: m.Name(),
			Value:  m.Value(),
			Unit:   string(m.Unit()),
			Source: m.Source(),
			TimeMs: m.Time().UnixMilli(),
		})
	}
	devs := make([]apiPerfDev, 0, len(devMap))
	for _, d := range devMap {
		devs = append(devs, d)
	}
	sort.Slice(devs, func(i, j int) bool {
		if devs[i].Kind != devs[j].Kind {
			return perfKindOrder(devs[i].Kind) < perfKindOrder(devs[j].Kind)
		}
		if devs[i].Index != devs[j].Index {
			return devs[i].Index < devs[j].Index
		}
		return devs[i].ID < devs[j].ID
	})

	resp := apiPerfSnapshotResponse{
		Enabled:         true,
		Now:             time.Now().UnixMilli(),
		Devices:         devs,
		Metrics:         out,
		WaitingForModel: waitingForModel(s.perf),
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

type envServerStats struct {
	PID             int     `json:"pid"`
	Version         string  `json:"version"`
	UptimeMs        int64   `json:"uptime_ms"`
	GoVersion       string  `json:"go_version"`
	Goroutines      int     `json:"goroutines"`
	GoAllocBytes    uint64  `json:"go_alloc_bytes"`
	ProcessRSSBytes uint64  `json:"process_rss_bytes,omitempty"`
	ProcessCPUPct   float64 `json:"process_cpu_percent,omitempty"`
	Paused          bool    `json:"paused"`
	Draining        bool    `json:"draining"`
	InflightCount   int     `json:"inflight_count"`
}

type envHostStats struct {
	CPUUtilPercent      *float64 `json:"cpu_util_percent,omitempty"`
	CPUCores            int      `json:"cpu_cores,omitempty"`
	MemTotalBytes       *float64 `json:"mem_total_bytes,omitempty"`
	MemUsedBytes        *float64 `json:"mem_used_bytes,omitempty"`
	MemAvailBytes       *float64 `json:"mem_available_bytes,omitempty"`
	MemUsedPercent      *float64 `json:"mem_used_percent,omitempty"`
	SwapTotalBytes      *float64 `json:"swap_total_bytes,omitempty"`
	SwapUsedBytes       *float64 `json:"swap_used_bytes,omitempty"`
	MemCommitUsedBytes  *float64 `json:"mem_commit_used_bytes,omitempty"`
	MemCommitLimitBytes *float64 `json:"mem_commit_limit_bytes,omitempty"`
	MemCommitPercent    *float64 `json:"mem_commit_percent,omitempty"`
	Load1m              *float64 `json:"load_1m,omitempty"`
	Load5m              *float64 `json:"load_5m,omitempty"`
	Load15m             *float64 `json:"load_15m,omitempty"`
	TempCelsius         *float64 `json:"temp_celsius,omitempty"`
}

type envDiskStats struct {
	Mount       string  `json:"mount"`
	TotalBytes  float64 `json:"total_bytes"`
	UsedBytes   float64 `json:"used_bytes"`
	FreeBytes   float64 `json:"free_bytes"`
	UsedPercent float64 `json:"used_percent"`
}

type envNetStats struct {
	Name      string  `json:"name"`
	RecvBytes float64 `json:"recv_bytes"`
	SentBytes float64 `json:"sent_bytes"`
}

type envGPUStats struct {
	ID             string   `json:"id"`
	Index          int      `json:"index"`
	Name           string   `json:"name"`
	Source         string   `json:"source,omitempty"`
	UtilPercent    *float64 `json:"util_percent,omitempty"`
	MemUsed        *float64 `json:"mem_used_bytes,omitempty"`
	MemTotal       *float64 `json:"mem_total_bytes,omitempty"`
	TempCelsius    *float64 `json:"temp_celsius,omitempty"`
	MemTemp        *float64 `json:"mem_temp_celsius,omitempty"`
	FanPercent     *float64 `json:"fan_percent,omitempty"`
	PowerWatts     *float64 `json:"power_watts,omitempty"`
	ClockSMMHz     *float64 `json:"clock_sm_mhz,omitempty"`
	ClockMemMHz    *float64 `json:"clock_mem_mhz,omitempty"`
	Throttled      *bool    `json:"throttled,omitempty"`
	ThrottleReason string   `json:"throttle_reason,omitempty"`
	PState         string   `json:"pstate,omitempty"`
}

type envModelProcessStats struct {
	Model      string  `json:"model"`
	State      string  `json:"state"`
	PID        int     `json:"pid,omitempty"`
	UptimeMs   int64   `json:"uptime_ms,omitempty"`
	Inflight   int64   `json:"inflight"`
	RSSBytes   uint64  `json:"rss_bytes,omitempty"`
	CPUPercent float64 `json:"cpu_percent,omitempty"`
}

type environmentResponse struct {
	Now            int64                       `json:"now"`
	OS             string                      `json:"os"`
	Arch           string                      `json:"arch"`
	Environment    string                      `json:"environment"`
	EnvironmentExt string                      `json:"environment_name,omitempty"`
	PerfEnabled    bool                        `json:"perf_enabled"`
	Monitors       []perf.MonitorStatus        `json:"monitors,omitempty"`
	Server         envServerStats              `json:"server"`
	Host           envHostStats                `json:"host"`
	Disks          []envDiskStats              `json:"disks"`
	Networks       []envNetStats               `json:"networks"`
	GPUs           []envGPUStats               `json:"gpus"`
	GPUProcs       []monitor.NvidiaComputeProc `json:"gpu_procs,omitempty"`
	Models         []envModelProcessStats      `json:"models"`
}

// handleAPIEnvironment returns a unified live view of the Windows/Linux host
// environment, hardware/monitor state, disk/network/GPU telemetry, and
// llama-swap + upstream model process resource usage.
func (s *Server) handleAPIEnvironment(w http.ResponseWriter, r *http.Request) {
	var memStats runtime.MemStats
	runtime.ReadMemStats(&memStats)

	selfRSS, selfCPU := readProcMetrics(r.Context(), os.Getpid())

	resp := environmentResponse{
		Now:         time.Now().UnixMilli(),
		OS:          runtime.GOOS,
		Arch:        runtime.GOARCH,
		Environment: "unknown",
		PerfEnabled: s.perfAvailable(),
		Server: envServerStats{
			PID:             os.Getpid(),
			Version:         s.build.Version,
			UptimeMs:        time.Since(s.startedAt).Milliseconds(),
			GoVersion:       runtime.Version(),
			Goroutines:      runtime.NumGoroutine(),
			GoAllocBytes:    memStats.Alloc,
			ProcessRSSBytes: selfRSS,
			ProcessCPUPct:   selfCPU,
			Paused:          s.pause != nil && s.pause.Paused(),
			Draining:        s.IsDraining(),
			InflightCount:   len(s.inflight.Current().Requests),
		},
		Disks:    []envDiskStats{},
		Networks: []envNetStats{},
		GPUs:     []envGPUStats{},
		Models:   []envModelProcessStats{},
	}

	if s.hardware != nil {
		if s.hardware.OperatingSystem.Name != nil && *s.hardware.OperatingSystem.Name != "" {
			resp.OS = *s.hardware.OperatingSystem.Name
		}
		resp.Environment = s.hardware.Environment.Kind
		if s.hardware.Environment.Name != nil {
			resp.EnvironmentExt = *s.hardware.Environment.Name
		}
	}

	if s.perfAvailable() {
		monitors, _ := s.perf.Monitors()
		resp.Monitors = monitors
		if snapshot, err := s.perf.Snapshot(r.Context()); err == nil {
			populateEnvTelemetry(&resp, snapshot)
		}
		if len(resp.GPUs) > 0 {
			qctx, qcancel := context.WithTimeout(r.Context(), time.Second)
			if exMap, err := monitor.QueryNvidiaExtras(qctx, ""); err == nil {
				for i := range resp.GPUs {
					if ex, ok := exMap[resp.GPUs[i].Index]; ok {
						resp.GPUs[i].PState = ex.PState
						resp.GPUs[i].ThrottleReason = ex.ThrottleReasons
						th := ex.IsThrottled
						resp.GPUs[i].Throttled = &th
						if ex.ClockSM > 0 && resp.GPUs[i].ClockSMMHz == nil {
							v := ex.ClockSM
							resp.GPUs[i].ClockSMMHz = &v
						}
						if ex.ClockMem > 0 && resp.GPUs[i].ClockMemMHz == nil {
							v := ex.ClockMem
							resp.GPUs[i].ClockMemMHz = &v
						}
					}
				}
			}
			if procs, err := monitor.QueryNvidiaComputeApps(qctx, ""); err == nil && len(procs) > 0 {
				resp.GPUProcs = procs
			}
			qcancel()
		}
	}

	statuses := s.local.RunningStatus()
	modelIDs := make([]string, 0, len(statuses))
	for id := range statuses {
		modelIDs = append(modelIDs, id)
	}
	sort.Strings(modelIDs)
	for _, id := range modelIDs {
		st := statuses[id]
		entry := envModelProcessStats{
			Model:    id,
			State:    string(st.State),
			PID:      st.PID,
			Inflight: st.Inflight,
		}
		if st.State == process.StateReady && !st.ReadySince.IsZero() {
			entry.UptimeMs = max(1, time.Since(st.ReadySince).Milliseconds())
		}
		if st.PID > 0 {
			entry.RSSBytes, entry.CPUPercent = readProcMetrics(r.Context(), st.PID)
		}
		resp.Models = append(resp.Models, entry)
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

func populateEnvTelemetry(resp *environmentResponse, snapshot []perf.Metric) {
	var cpuSum float64
	var cpuCount int

	disks := make(map[string]*envDiskStats)
	nets := make(map[string]*envNetStats)
	gpus := make(map[string]*envGPUStats)

	for _, m := range snapshot {
		d := m.Device()
		v := m.Value()
		switch d.Kind {
		case perf.DeviceCPU:
			if m.Name() == perf.MetricCPUUtil {
				cpuSum += v
				cpuCount++
			}
		case perf.DeviceSystem:
			val := v
			switch m.Name() {
			case perf.MetricMemTotal:
				resp.Host.MemTotalBytes = &val
			case perf.MetricMemUsed:
				resp.Host.MemUsedBytes = &val
			case perf.MetricMemAvailable:
				resp.Host.MemAvailBytes = &val
			case perf.MetricSwapTotal:
				resp.Host.SwapTotalBytes = &val
			case perf.MetricSwapUsed:
				resp.Host.SwapUsedBytes = &val
			case perf.MetricMemCommitUsed:
				resp.Host.MemCommitUsedBytes = &val
			case perf.MetricMemCommitLimit:
				resp.Host.MemCommitLimitBytes = &val
			case perf.MetricLoad1:
				resp.Host.Load1m = &val
			case perf.MetricLoad5:
				resp.Host.Load5m = &val
			case perf.MetricLoad15:
				resp.Host.Load15m = &val
			case perf.MetricSystemTemp:
				resp.Host.TempCelsius = &val
			}
		case perf.DeviceDisk:
			dk := disks[d.ID]
			if dk == nil {
				dk = &envDiskStats{Mount: d.Name}
				disks[d.ID] = dk
			}
			switch m.Name() {
			case perf.MetricDiskTotal:
				dk.TotalBytes = v
			case perf.MetricDiskUsed:
				dk.UsedBytes = v
			case perf.MetricDiskFree:
				dk.FreeBytes = v
			case perf.MetricDiskUtil:
				dk.UsedPercent = v
			}
		case perf.DeviceNet:
			nt := nets[d.ID]
			if nt == nil {
				nt = &envNetStats{Name: d.Name}
				nets[d.ID] = nt
			}
			switch m.Name() {
			case perf.MetricNetRecv:
				nt.RecvBytes = v
			case perf.MetricNetSent:
				nt.SentBytes = v
			}
		case perf.DeviceGPU:
			g := gpus[d.ID]
			if g == nil {
				g = &envGPUStats{ID: d.ID, Index: d.Index, Name: d.Name, Source: m.Source()}
				gpus[d.ID] = g
			}
			val := v
			switch m.Name() {
			case perf.MetricGPUUtil:
				g.UtilPercent = &val
			case perf.MetricGPUMemUsed:
				g.MemUsed = &val
			case perf.MetricGPUMemTotal:
				g.MemTotal = &val
			case perf.MetricGPUTemp:
				g.TempCelsius = &val
			case perf.MetricGPUMemTemp:
				g.MemTemp = &val
			case perf.MetricGPUFan:
				g.FanPercent = &val
			case perf.MetricGPUPower:
				g.PowerWatts = &val
			case perf.MetricGPUClockSM:
				g.ClockSMMHz = &val
			case perf.MetricGPUClockMem:
				g.ClockMemMHz = &val
			case perf.MetricGPUThrottle:
				b := val > 0
				g.Throttled = &b
			}
		}
	}

	if cpuCount > 0 {
		avg := cpuSum / float64(cpuCount)
		resp.Host.CPUUtilPercent = &avg
		resp.Host.CPUCores = cpuCount
	}
	if resp.Host.MemTotalBytes != nil && *resp.Host.MemTotalBytes > 0 && resp.Host.MemUsedBytes != nil {
		pct := (*resp.Host.MemUsedBytes / *resp.Host.MemTotalBytes) * 100
		resp.Host.MemUsedPercent = &pct
	}
	if resp.Host.MemCommitLimitBytes != nil && *resp.Host.MemCommitLimitBytes > 0 && resp.Host.MemCommitUsedBytes != nil {
		pct := (*resp.Host.MemCommitUsedBytes / *resp.Host.MemCommitLimitBytes) * 100
		resp.Host.MemCommitPercent = &pct
	}

	for _, dk := range disks {
		resp.Disks = append(resp.Disks, *dk)
	}
	sort.Slice(resp.Disks, func(i, j int) bool { return resp.Disks[i].Mount < resp.Disks[j].Mount })

	for _, nt := range nets {
		resp.Networks = append(resp.Networks, *nt)
	}
	sort.Slice(resp.Networks, func(i, j int) bool { return resp.Networks[i].Name < resp.Networks[j].Name })

	for _, g := range gpus {
		resp.GPUs = append(resp.GPUs, *g)
	}
	sort.Slice(resp.GPUs, func(i, j int) bool {
		if resp.GPUs[i].Index != resp.GPUs[j].Index {
			return resp.GPUs[i].Index < resp.GPUs[j].Index
		}
		return resp.GPUs[i].ID < resp.GPUs[j].ID
	})
}

func readProcMetrics(ctx context.Context, pid int) (rssBytes uint64, cpuPct float64) {
	if pid <= 0 {
		return 0, 0
	}
	p, err := gopsproc.NewProcessWithContext(ctx, int32(pid))
	if err != nil {
		return 0, 0
	}
	if memInfo, err := p.MemoryInfoWithContext(ctx); err == nil && memInfo != nil {
		rssBytes = memInfo.RSS
	}
	if pct, err := p.CPUPercentWithContext(ctx); err == nil {
		cpuPct = pct
	}
	return rssBytes, cpuPct
}
