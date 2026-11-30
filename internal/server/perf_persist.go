package server

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/perf"
	"github.com/mostlygeek/llama-swap/internal/process"
	"github.com/mostlygeek/llama-swap/internal/store"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

func (s *Server) startPerfPersistence() {
	if s.store == nil || !s.perfAvailable() || !s.cfg.Performance.Retention.PersistEnabled() {
		return
	}
	host, _ := os.Hostname()
	osName := runtime.GOOS
	rawHours := s.cfg.Performance.Retention.EffectiveRawHours()
	minDays := s.cfg.Performance.Retention.EffectiveMinuteDays()
	hourDays := s.cfg.Performance.Retention.EffectiveHourDays()

	s.bgWG.Add(1)
	go func() {
		defer s.bgWG.Done()
		sampleTicker := time.NewTicker(15 * time.Second)
		rollupTicker := time.NewTicker(5 * time.Minute)
		defer sampleTicker.Stop()
		defer rollupTicker.Stop()

		for {
			select {
			case <-s.shutdownCtx.Done():
				return
			case <-sampleTicker.C:
				ctx, cancel := context.WithTimeout(s.shutdownCtx, 3*time.Second)
				metrics, err := s.perf.Snapshot(ctx)
				if err == nil && len(metrics) > 0 {
					statuses := map[string]process.Status{}
					if s.local != nil {
						statuses = s.local.RunningStatus()
					}
					writes := buildPerfSampleWrites(time.Now().UTC(), host, osName, metrics, statuses, func(pid int) (uint64, float64) {
						return readProcMetrics(ctx, pid)
					})
					if len(writes) > 0 {
						_ = s.store.PerfHistory().WriteSamples(ctx, writes)
					}
				}
				cancel()
			case <-rollupTicker.C:
				ctx, cancel := context.WithTimeout(s.shutdownCtx, 10*time.Second)
				_ = s.store.PerfHistory().RollupAndPrune(ctx, rawHours, minDays, hourDays)
				_, _ = s.store.OpsEvents().Prune(ctx, 2000)
				cancel()
			}
		}
	}()
}

func buildPerfSampleWrites(
	now time.Time,
	host string,
	osName string,
	metrics []perf.Metric,
	statuses map[string]process.Status,
	readProc func(int) (uint64, float64),
) []store.PerfSampleWrite {
	writes := make([]store.PerfSampleWrite, 0, len(metrics)+len(statuses)*2)
	var cpuSum float64
	var cpuCount int

	for _, m := range metrics {
		d := m.Device()
		switch d.Kind {
		case perf.DeviceCPU:
			if m.Name() == perf.MetricCPUUtil {
				cpuSum += m.Value()
				cpuCount++
			}
		case perf.DeviceSystem, perf.DeviceGPU, perf.DeviceDisk:
			writes = append(writes, store.PerfSampleWrite{
				Timestamp: now,
				OS:        osName,
				Host:      host,
				DeviceID:  d.ID,
				Metric:    m.Name(),
				Value:     m.Value(),
			})
		}
	}
	if cpuCount > 0 {
		writes = append(writes, store.PerfSampleWrite{
			Timestamp: now,
			OS:        osName,
			Host:      host,
			DeviceID:  "system",
			Metric:    perf.MetricCPUUtil,
			Value:     cpuSum / float64(cpuCount),
		})
	}
	if readProc != nil {
		for modelID, st := range statuses {
			if st.State == process.StateReady && st.PID > 0 {
				rss, cpuPct := readProc(st.PID)
				devID := "model:" + modelID
				if rss > 0 {
					writes = append(writes, store.PerfSampleWrite{
						Timestamp: now,
						OS:        osName,
						Host:      host,
						DeviceID:  devID,
						Metric:    "model.rss_bytes",
						Value:     float64(rss),
					})
				}
				writes = append(writes, store.PerfSampleWrite{
					Timestamp: now,
					OS:        osName,
					Host:      host,
					DeviceID:  devID,
					Metric:    "model.cpu_percent",
					Value:     cpuPct,
				})
			}
		}
	}
	return writes
}

func (s *Server) handleAPIPerformanceSeries(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		swaputil.SendResponse(w, r, http.StatusServiceUnavailable, "performance store not configured")
		return
	}
	q := r.URL.Query()
	metric := strings.TrimSpace(q.Get("metric"))
	if metric == "" {
		metric = perf.MetricGPUUtil
	}
	hours := 24
	if raw := strings.TrimSpace(q.Get("hours")); raw != "" {
		if h, err := strconv.Atoi(raw); err == nil && h > 0 && h <= 24*90 {
			hours = h
		}
	}
	limit := 3000
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if l, err := strconv.Atoi(raw); err == nil && l > 0 && l <= 10000 {
			limit = l
		}
	}

	points, err := s.store.PerfHistory().QuerySeries(r.Context(), store.PerfSeriesQuery{
		Metric:   metric,
		OS:       strings.TrimSpace(q.Get("os")),
		DeviceID: strings.TrimSpace(q.Get("device")),
		Hours:    hours,
		Limit:    limit,
	})
	if err != nil {
		swaputil.SendResponse(w, r, http.StatusInternalServerError, err.Error())
		return
	}

	osSet := map[string]bool{}
	for _, pt := range points {
		if pt.OS != "" {
			osSet[pt.OS] = true
		}
	}
	oses := make([]string, 0, len(osSet))
	for k := range osSet {
		oses = append(oses, k)
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"metric":      metric,
		"hours":       hours,
		"os":          strings.TrimSpace(q.Get("os")),
		"device":      strings.TrimSpace(q.Get("device")),
		"oses":        oses,
		"current_os":  runtime.GOOS,
		"series":      points,
		"persisted":   s.cfg.Performance.Retention.PersistEnabled(),
		"retention_h": s.cfg.Performance.Retention.EffectiveRawHours(),
	})
}
