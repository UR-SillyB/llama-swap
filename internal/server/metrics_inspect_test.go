package server

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/mostlygeek/llama-swap/internal/chain"
	"github.com/mostlygeek/llama-swap/internal/config"
	"github.com/mostlygeek/llama-swap/internal/logmon"
	"github.com/mostlygeek/llama-swap/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServer_MetricsFallbackSpeedAndTTFT(t *testing.T) {
	mm := newTestMetricsMonitor(t, logmon.NewWriter(io.Discard), 10, 0)
	cfg := config.Config{Models: map[string]config.ModelConfig{"m": {}}}

	handler := chain.New(CreateMetricsMiddleware(mm, cfg)).ThenFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		// Wait briefly before sending first content token so TTFT >= 10ms.
		time.Sleep(15 * time.Millisecond)
		io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}\n\n")
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		time.Sleep(25 * time.Millisecond)
		io.WriteString(w, "data: {\"usage\":{\"prompt_tokens\":20,\"completion_tokens\":10}}\n\ndata: [DONE]\n\n")
	})

	w := httptest.NewRecorder()
	handler.ServeHTTP(w, chatRequest("m"))
	require.Equal(t, http.StatusOK, w.Code)

	entries := metricsEntries(t, mm)
	require.Len(t, entries, 1)
	entry := entries[0]
	assert.GreaterOrEqual(t, entry.TtftMs, 10)
	assert.Greater(t, entry.Tokens.TokensPerSecond, 0.0)
	assert.Greater(t, entry.Tokens.PromptPerSecond, 0.0)
}

func TestServer_APIActivityInspectExportAndDelete(t *testing.T) {
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
	ctx := t.Context()

	_, err := s.store.Activity().Insert(ctx, store.ActivityLogEntry{
		Timestamp:      time.Now().Add(-time.Minute),
		Src:            "ip:127.0.0.1",
		Model:          "m1",
		Task:           "chat",
		ReqPath:        "/v1/chat/completions",
		RespStatusCode: 200,
		DurationMs:     500,
		TtftMs:         50,
		Tokens:         store.TokenMetrics{InputTokens: 20, OutputTokens: 10, TokensPerSecond: 20},
	})
	require.NoError(t, err)
	_, err = s.store.Activity().Insert(ctx, store.ActivityLogEntry{
		Timestamp:      time.Now(),
		Src:            "ip:127.0.0.1",
		Model:          "m1",
		Task:           "chat",
		ReqPath:        "/v1/chat/completions",
		RespStatusCode: 500,
		DurationMs:     12000,
		TtftMs:         -1,
		ErrorMsg:       "model crash",
	})
	require.NoError(t, err)

	// Inspect endpoint.
	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/metrics/inspect", nil))
	require.Equal(t, http.StatusOK, w.Code)
	var report store.ActivityInspectReport
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &report))
	assert.Equal(t, 2, report.TotalRequests)
	assert.Equal(t, 1, report.ErrorRequests)
	assert.Equal(t, 1, report.SlowRequests)

	// CSV export filtered to errors.
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/metrics/activity/export?format=csv&status=error", nil))
	require.Equal(t, http.StatusOK, w.Code)
	csvOut := w.Body.String()
	assert.True(t, strings.Contains(csvOut, "model crash"))
	assert.False(t, strings.Contains(csvOut, ",200,"))

	// Delete without filter must fail.
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/metrics/activity", nil))
	require.Equal(t, http.StatusBadRequest, w.Code)

	// Delete error rows.
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/metrics/activity?status=error", nil))
	require.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), `"deleted":1`)
}
