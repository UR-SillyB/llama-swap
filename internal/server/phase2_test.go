package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/mostlygeek/llama-swap/internal/config"
	"github.com/mostlygeek/llama-swap/internal/perf"
	"github.com/mostlygeek/llama-swap/internal/perf/monitor"
	"github.com/mostlygeek/llama-swap/internal/process"
	"github.com/mostlygeek/llama-swap/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAlertEngine_HysteresisAndRecovery(t *testing.T) {
	cfg := config.AlertsConfig{
		Rules: []config.AlertRuleConfig{
			{
				Name:       "gpu_hot",
				Metric:     "gpu.temp",
				Op:         ">=",
				Value:      85,
				ForSeconds: 30,
			},
		},
	}

	eng := newAlertEngine(cfg)
	t0 := time.Now().UTC()
	var fired, resolved int

	// Initial breach starts pending window without firing yet.
	eng.Evaluate(t0, map[string]float64{"gpu.temp": 88}, 0, func(_ AlertStatus, f bool) {
		if f {
			fired++
		} else {
			resolved++
		}
	})
	statuses, _ := eng.Statuses()
	require.Len(t, statuses, 1)
	assert.False(t, statuses[0].Active)
	assert.Equal(t, 0, fired)

	// After 35s >= ForSeconds(30), alert transitions to active and fires once.
	eng.Evaluate(t0.Add(35*time.Second), map[string]float64{"gpu.temp": 89}, 0, func(st AlertStatus, f bool) {
		if f {
			fired++
			assert.Equal(t, "gpu_hot", st.Name)
			assert.Contains(t, st.Message, "gpu.temp")
		} else {
			resolved++
		}
	})
	statuses, _ = eng.Statuses()
	assert.True(t, statuses[0].Active)
	assert.Equal(t, 1, fired)

	// Dropping back below threshold resolves the alert.
	eng.Evaluate(t0.Add(50*time.Second), map[string]float64{"gpu.temp": 72}, 0, func(_ AlertStatus, f bool) {
		if f {
			fired++
		} else {
			resolved++
		}
	})
	statuses, _ = eng.Statuses()
	assert.False(t, statuses[0].Active)
	assert.Equal(t, 1, resolved)
}

func TestFindGPUYieldCandidates(t *testing.T) {
	now := time.Now()
	statuses := map[string]process.Status{
		"pinned-idle": {
			State:      process.StateReady,
			PID:        101,
			Pinned:     true,
			Inflight:   0,
			LastUsedAt: now.Add(-120 * time.Second),
		},
		"busy-unpinned": {
			State:      process.StateReady,
			PID:        102,
			Pinned:     false,
			Inflight:   1,
			LastUsedAt: now.Add(-120 * time.Second),
		},
		"recent-idle": {
			State:      process.StateReady,
			PID:        103,
			Pinned:     false,
			Inflight:   0,
			LastUsedAt: now.Add(-5 * time.Second),
		},
		"victim-idle": {
			State:      process.StateReady,
			PID:        104,
			Pinned:     false,
			Inflight:   0,
			LastUsedAt: now.Add(-45 * time.Second),
		},
	}

	procs := []monitor.NvidiaComputeProc{
		{PID: 101, Name: "llama-server", UsedMiB: 6000},
		{PID: 9999, Name: "comfyui", UsedMiB: 2500},
	}

	extMiB, victims := findGPUYieldCandidates(statuses, procs, 2000, 30, now)
	assert.InDelta(t, 2500.0, extMiB, 0.1)
	assert.Equal(t, []string{"victim-idle"}, victims)

	// Below threshold returns no victims.
	_, victimsNone := findGPUYieldCandidates(statuses, procs, 4000, 30, now)
	assert.Empty(t, victimsNone)
}

func TestServer_Phase2Endpoints(t *testing.T) {
	s := newTestServer(&stubRouter{}, nil)
	defer s.Shutdown(time.Second)

	ctx := context.Background()
	now := time.Now().UTC()
	require.NoError(t, s.store.PerfHistory().WriteSamples(ctx, []store.PerfSampleWrite{
		{Timestamp: now.Add(-5 * time.Minute), OS: "linux", Host: "rog", DeviceID: "gpu:0", Metric: perf.MetricGPUUtil, Value: 44.5},
		{Timestamp: now.Add(-5 * time.Minute), OS: "windows", Host: "rog-win", DeviceID: "gpu:0", Metric: perf.MetricGPUUtil, Value: 61.0},
	}))

	s.recordOpsEvent("pin", "qwen3", "pinned", "info")

	// /api/performance/series
	req := httptest.NewRequest(http.MethodGet, "/api/performance/series?metric=gpu.util&hours=1", nil)
	rec := httptest.NewRecorder()
	s.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	var seriesResp struct {
		Metric string                  `json:"metric"`
		Series []store.PerfSeriesPoint `json:"series"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &seriesResp))
	assert.Equal(t, "gpu.util", seriesResp.Metric)
	assert.Len(t, seriesResp.Series, 2)

	// /api/events/history
	evReq := httptest.NewRequest(http.MethodGet, "/api/events/history?limit=10", nil)
	evRec := httptest.NewRecorder()
	s.ServeHTTP(evRec, evReq)
	require.Equal(t, http.StatusOK, evRec.Code)

	var evResp struct {
		Events []store.OpsEvent `json:"events"`
	}
	require.NoError(t, json.Unmarshal(evRec.Body.Bytes(), &evResp))
	require.NotEmpty(t, evResp.Events)
	assert.Equal(t, "pin", evResp.Events[0].EventType)

	// /api/alerts
	alReq := httptest.NewRequest(http.MethodGet, "/api/alerts", nil)
	alRec := httptest.NewRecorder()
	s.ServeHTTP(alRec, alReq)
	require.Equal(t, http.StatusOK, alRec.Code)

	// /api/doctor
	docReq := httptest.NewRequest(http.MethodGet, "/api/doctor", nil)
	docRec := httptest.NewRecorder()
	s.ServeHTTP(docRec, docReq)
	require.Equal(t, http.StatusOK, docRec.Code)
}
