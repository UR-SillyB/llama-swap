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

func TestMetrics_TtftExcludesQueue(t *testing.T) {
	rec := newBodyCopier(httptest.NewRecorder())
	rec.Header().Set("Content-Type", "text/event-stream")
	rec.WriteHeader(http.StatusOK)
	// Pretend the request entered the middleware 100ms ago and waited 60ms in
	// the queue or a cold load before dispatch.
	rec.start = time.Now().Add(-100 * time.Millisecond)
	rec.setQueueMs(60)
	// FirstContent is recorded "now", so measured TTFT is ~100ms; the queue
	// must come back out, leaving ~40ms of real upstream latency.
	rec.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}\n\n"))

	ttft := rec.TtftMs()
	assert.GreaterOrEqual(t, ttft, 35, "queue time should be excluded from TTFT")
	assert.LessOrEqual(t, ttft, 55, "got %d, expected roughly 100ms minus a 60ms queue", ttft)
}

func TestMetrics_HasTokenContent(t *testing.T) {
	cases := []struct {
		name  string
		chunk string
		want  bool
	}{
		{"generated text", `data: {"choices":[{"delta":{"content":"hi"}}]}`, true},
		{"reasoning text", `data: {"choices":[{"delta":{"reasoning_content":"think"}}]}`, true},
		{"role-only delta is not a token", `data: {"choices":[{"delta":{"role":"assistant","content":""}}]}`, false},
		{"empty content", `data: {"choices":[{"delta":{"content":""}}]}`, false},
		{"choices key alone", `data: {"choices":[{"index":0,"delta":{}}]}`, false},
		{"completion text", `data: {"choices":[{"text":"hi","delta":{}}]}`, true},
		{"done sentinel", `data: [DONE]`, false},
		{"usage tail", `data: {"usage":{"completion_tokens":3}}`, false},
		{"responses text delta", `data: {"type":"response.output_text.delta","delta":"Hi"}`, true},
		{"responses reasoning text delta", `data: {"type":"response.reasoning_text.delta","delta":"hmm"}`, true},
		{"responses reasoning summary delta", `data: {"type":"response.reasoning_summary_text.delta","delta":"so"}`, true},
		{"responses created event", `data: {"type":"response.created","response":{"text":{"format":{"type":"text"}}}}`, false},
		{"anthropic thinking delta", `data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hmm"}}`, true},
		{"anthropic content_block_start empty", `data: {"type":"content_block_start","content_block":{"type":"text","text":""}}`, false},
		{"reasoning field delta", `data: {"choices":[{"delta":{"reasoning":"hmm"}}]}`, true},
		{"tool-call arguments delta", `data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":"{\"a"}}]}}]}`, true},
		{"tool-call empty arguments", `data: {"choices":[{"delta":{"tool_calls":[{"function":{"arguments":""}}]}}]}`, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assert.Equal(t, tc.want, hasTokenContent([]byte(tc.chunk)))
		})
	}
}

func TestMetrics_FallbackSpeedExcludesQueue(t *testing.T) {
	// A cold load waited 2000ms and prefilled for 1000ms; only the ~500ms
	// after the first token generated text. Dividing by the full 3500ms
	// understates decode speed ~7x, and one such row dragged the average down.
	tm := ActivityLogEntry{
		RespStatusCode: http.StatusOK,
		DurationMs:     3500,
		QueueMs:        2000,
		TtftMs:         1000, // already excludes the queue, see responseBodyCopier.TtftMs
		Tokens:         TokenMetrics{OutputTokens: 50},
	}
	applyFallbackSpeed(&tm, "text/event-stream")

	assert.True(t, tm.SpeedEstimated)
	// 50 tokens over (3500-2000-1000)=500ms = 100 tok/s.
	assert.InDelta(t, 100.0, tm.Tokens.TokensPerSecond, 0.01)

	// Non-stream: nothing marks where prefill ended and decode began, so the
	// window can only be queue-excluded. It still counts prefill seconds as
	// generation (understating the rate), which is why the row is flagged.
	ns := ActivityLogEntry{
		RespStatusCode: http.StatusOK,
		DurationMs:     1500,
		QueueMs:        500,
		TtftMs:         1200, // set but ignored: not a stream
		Tokens:         TokenMetrics{OutputTokens: 100},
	}
	applyFallbackSpeed(&ns, "application/json")
	// 100 tokens over (1500-500)=1000ms = 100 tok/s.
	assert.InDelta(t, 100.0, ns.Tokens.TokensPerSecond, 0.01)
	assert.True(t, ns.SpeedEstimated)
}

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

func TestServer_APIActivityStatsFollowsFilter(t *testing.T) {
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
	ctx := t.Context()

	rows := []store.ActivityLogEntry{
		{Timestamp: time.Now().Add(-2 * time.Minute), Model: "fast", RespStatusCode: 200,
			Tokens: store.TokenMetrics{OutputTokens: 40, TokensPerSecond: 90}},
		{Timestamp: time.Now().Add(-time.Minute), Model: "slow", RespStatusCode: 200,
			Tokens: store.TokenMetrics{OutputTokens: 40, TokensPerSecond: 4}, SpeedEstimated: true},
		{Timestamp: time.Now(), Model: "slow", RespStatusCode: 503, ErrorMsg: "upstream down"},
	}
	for _, row := range rows {
		if _, err := s.store.Activity().Insert(ctx, row); err != nil {
			t.Fatalf("Insert: %v", err)
		}
	}

	// Unfiltered: every row, with one estimated speed.
	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/metrics/stats", nil))
	require.Equal(t, http.StatusOK, w.Code)
	var all store.ActivityStats
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &all))
	assert.Equal(t, 3, all.TotalRequests)
	assert.Equal(t, 1, all.ErrorRequests)
	assert.Equal(t, 1, all.EstimatedRequests)
	assert.Greater(t, all.P50TokensPerSecond, 0.0)

	// Filtered to one model: the cards describe that model only, matching
	// what the table shows for the same filter.
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/metrics/stats?model=slow", nil))
	require.Equal(t, http.StatusOK, w.Code)
	var slow store.ActivityStats
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &slow))
	assert.Equal(t, 2, slow.TotalRequests)
	assert.Equal(t, 40, slow.TotalOutputTokens)
	assert.Equal(t, 1, slow.ErrorRequests)

	// An invalid filter is rejected rather than silently ignored.
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/metrics/stats?min_id=9&max_id=2", nil))
	assert.Equal(t, http.StatusBadRequest, w.Code)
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

	// The header carries the timing fields so an export keeps the same
	// columns the dashboard shows.
	header, _, _ := strings.Cut(csvOut, "\n")
	assert.Contains(t, header, "queue_ms")
	assert.Contains(t, header, "cold_load")
	assert.Contains(t, header, "speed_estimated")
	assert.Equal(t, 20, len(strings.Split(header, ",")), "header and row width must stay in sync")
	assert.Contains(t, csvOut, ",0,false,false,model crash")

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
