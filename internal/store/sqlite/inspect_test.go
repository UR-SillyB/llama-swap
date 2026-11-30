package sqlite

import (
	"context"
	"testing"
	"time"

	"github.com/mostlygeek/llama-swap/internal/store"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestStore_ActivityFiltersInspectAndDelete(t *testing.T) {
	ctx := context.Background()
	st, err := New("", "")
	require.NoError(t, err)
	defer st.Close()

	base := time.Date(2026, 11, 30, 10, 0, 0, 0, time.UTC)
	entries := []store.ActivityLogEntry{
		{
			Timestamp:      base,
			Src:            "ip:127.0.0.1",
			Model:          "qwen3-8b",
			Task:           "chat",
			Route:          "local",
			ReqPath:        "/v1/chat/completions",
			RespStatusCode: 200,
			DurationMs:     800,
			TtftMs:         120,
			CaptureID:      "cap-1",
			Tokens:         store.TokenMetrics{InputTokens: 100, OutputTokens: 40, PromptPerSecond: 200, TokensPerSecond: 50},
		},
		{
			Timestamp:      base.Add(time.Minute),
			Src:            "ip:10.0.0.2",
			Model:          "qwen3-8b",
			Task:           "chat",
			Route:          "local",
			ReqPath:        "/v1/chat/completions",
			RespStatusCode: 200,
			DurationMs:     15000,
			TtftMs:         1200,
			Tokens:         store.TokenMetrics{InputTokens: 500, OutputTokens: 30, PromptPerSecond: 100, TokensPerSecond: 2.0},
		},
		{
			Timestamp:      base.Add(2 * time.Minute),
			Src:            "ip:10.0.0.3",
			Model:          "llama-70b",
			Task:           "chat",
			Route:          "peer",
			ReqPath:        "/v1/chat/completions",
			RespStatusCode: 502,
			DurationMs:     300,
			TtftMs:         -1,
			ErrorMsg:       "upstream connection refused",
		},
	}

	for _, e := range entries {
		_, err := st.Activity().Insert(ctx, e)
		require.NoError(t, err)
	}

	// Filter by error status.
	errPage, err := st.Activity().List(ctx, store.ActivityQuery{
		ActivityFilter: store.ActivityFilter{StatusGroup: "error"},
	})
	require.NoError(t, err)
	require.Len(t, errPage.Data, 1)
	assert.Equal(t, "llama-70b", errPage.Data[0].Model)

	// Filter by slow tps and keyword search.
	slowPage, err := st.Activity().List(ctx, store.ActivityQuery{
		ActivityFilter: store.ActivityFilter{MaxTokensPerSec: 5.0, Search: "qwen3"},
	})
	require.NoError(t, err)
	require.Len(t, slowPage.Data, 1)
	assert.Equal(t, 1200, slowPage.Data[0].TtftMs)

	// Inspect report.
	report, err := st.Activity().Inspect(ctx, store.ActivityInspectQuery{
		SlowDurationMs: 10000,
		SlowTPS:        5.0,
	})
	require.NoError(t, err)
	assert.Equal(t, 3, report.TotalRequests)
	assert.Equal(t, 2, report.SuccessRequests)
	assert.Equal(t, 1, report.ErrorRequests)
	assert.Equal(t, 1, report.SlowRequests)
	require.Len(t, report.TopErrors, 1)
	assert.Equal(t, "upstream connection refused", report.TopErrors[0].ErrorMsg)
	require.Len(t, report.ModelSummaries, 2)

	// Delete only error rows.
	deleted, err := st.Activity().Delete(ctx, store.ActivityFilter{StatusGroup: "error"})
	require.NoError(t, err)
	assert.Equal(t, int64(1), deleted)

	remaining, err := st.Activity().List(ctx, store.ActivityQuery{Limit: 10})
	require.NoError(t, err)
	assert.Equal(t, 2, remaining.Total)
}
