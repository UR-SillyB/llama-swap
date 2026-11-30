package server

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/perf/monitor"
	"github.com/mostlygeek/llama-swap/internal/process"
)

func (s *Server) startGPUYieldWatcher() {
	if !s.cfg.GPUYield.Enabled {
		return
	}
	s.bgWG.Add(1)
	go func() {
		defer s.bgWG.Done()
		interval := s.cfg.GPUYield.EffectiveSweepInterval()
		if interval <= 0 {
			interval = 10 * time.Second
		}
		ticker := time.NewTicker(interval)
		defer ticker.Stop()

		thresholdMiB := s.cfg.GPUYield.EffectiveOtherVRAMMiB()
		holdSec := s.cfg.GPUYield.EffectiveHoldSeconds()
		for {
			select {
			case <-s.shutdownCtx.Done():
				return
			case <-ticker.C:
				s.runGPUYieldCheck(thresholdMiB, holdSec)
			}
		}
	}()
}

func (s *Server) runGPUYieldCheck(thresholdMiB float64, holdSec int) {
	if s.local == nil || s.shuttingDown.Load() {
		return
	}
	var allStatus map[string]process.Status
	if gov, ok := s.local.(interface {
		AllStatus() map[string]process.Status
	}); ok {
		allStatus = gov.AllStatus()
	} else {
		allStatus = s.local.RunningStatus()
	}

	hasUnpinnedReady := false
	for _, st := range allStatus {
		if st.State == process.StateReady && !st.Pinned && st.Inflight == 0 {
			hasUnpinnedReady = true
			break
		}
	}
	if !hasUnpinnedReady {
		return
	}

	ctx, cancel := context.WithTimeout(s.shutdownCtx, 2*time.Second)
	defer cancel()
	procs, err := monitor.QueryNvidiaComputeApps(ctx, "")
	if err != nil || len(procs) == 0 {
		return
	}

	extMiB, victims := findGPUYieldCandidates(allStatus, procs, thresholdMiB, holdSec, time.Now())
	if len(victims) == 0 {
		return
	}

	s.logs.ProxyLogs.Infof("gpu_yield: external CUDA VRAM=%.0f MiB (>= %.0f MiB), unloading idle unpinned models: %v", extMiB, thresholdMiB, victims)
	s.local.Unload(0, victims...)
	s.recordOpsEvent("yield", strings.Join(victims, ","),
		formatYieldDetail(extMiB, victims), "warn")
}

func formatYieldDetail(extMiB float64, victims []string) string {
	return fmt.Sprintf("external GPU VRAM reached %.0f MiB; yielded idle unpinned model(s): %s", extMiB, strings.Join(victims, ", "))
}

func findGPUYieldCandidates(
	statuses map[string]process.Status,
	procs []monitor.NvidiaComputeProc,
	thresholdMiB float64,
	holdSec int,
	now time.Time,
) (externalMiB float64, victims []string) {
	managedPIDs := make(map[int]bool, len(statuses))
	for _, st := range statuses {
		if st.PID > 0 {
			managedPIDs[st.PID] = true
		}
	}
	for _, p := range procs {
		if p.PID > 0 && !managedPIDs[p.PID] {
			externalMiB += p.UsedMiB
		}
	}
	if externalMiB < thresholdMiB {
		return externalMiB, nil
	}

	holdDur := time.Duration(holdSec) * time.Second
	for id, st := range statuses {
		if st.State != process.StateReady || st.Pinned || st.Inflight > 0 {
			continue
		}
		lastAt := st.LastUsedAt
		if lastAt.IsZero() {
			lastAt = st.ReadySince
		}
		if lastAt.IsZero() {
			continue
		}
		if now.Sub(lastAt) >= holdDur {
			victims = append(victims, id)
		}
	}
	return externalMiB, victims
}
