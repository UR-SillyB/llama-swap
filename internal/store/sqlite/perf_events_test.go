package sqlite

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/mostlygeek/llama-swap/internal/store"
)

func TestStore_ActivityQueueAndColdLoad(t *testing.T) {
	ctx := context.Background()
	st, err := New("", "")
	require.NoError(t, err)
	defer st.Close()

	inserted, err := st.Activity().Insert(ctx, store.ActivityLogEntry{
		Timestamp:      time.Now().UTC(),
		Src:            "127.0.0.1",
		Model:          "qwen3",
		ReqPath:        "/v1/chat/completions",
		RespStatusCode: 200,
		DurationMs:     1200,
		TtftMs:         180,
		QueueMs:        42,
		ColdLoad:       true,
	})
	require.NoError(t, err)
	assert.Equal(t, 42, inserted.QueueMs)
	assert.True(t, inserted.ColdLoad)

	page, err := st.Activity().List(ctx, store.ActivityQuery{Sort: "queue", Order: "desc"})
	require.NoError(t, err)
	require.Len(t, page.Data, 1)
	assert.Equal(t, 42, page.Data[0].QueueMs)
	assert.True(t, page.Data[0].ColdLoad)
}

func TestStore_PerfHistoryAndOpsEvents(t *testing.T) {
	ctx := context.Background()
	st, err := New("", "")
	require.NoError(t, err)
	defer st.Close()

	now := time.Now().UTC().Truncate(time.Minute)
	err = st.PerfHistory().WriteSamples(ctx, []store.PerfSampleWrite{
		{Timestamp: now.Add(-10 * time.Minute), OS: "linux", Host: "rog", DeviceID: "gpu:0", Metric: "gpu.util", Value: 20},
		{Timestamp: now.Add(-10*time.Minute + 20*time.Second), OS: "linux", Host: "rog", DeviceID: "gpu:0", Metric: "gpu.util", Value: 40},
		{Timestamp: now.Add(-10 * time.Minute), OS: "windows", Host: "rog-win", DeviceID: "gpu:0", Metric: "gpu.util", Value: 65},
	})
	require.NoError(t, err)

	rawPts, err := st.PerfHistory().QuerySeries(ctx, store.PerfSeriesQuery{
		Metric: "gpu.util",
		Hours:  1,
	})
	require.NoError(t, err)
	require.Len(t, rawPts, 3)

	require.NoError(t, st.PerfHistory().RollupAndPrune(ctx, 24, 7, 90))

	minPts, err := st.PerfHistory().QuerySeries(ctx, store.PerfSeriesQuery{
		Metric: "gpu.util",
		OS:     "linux",
		Hours:  24,
	})
	require.NoError(t, err)
	require.Len(t, minPts, 1)
	assert.InDelta(t, 30.0, minPts[0].Value, 0.01)
	assert.InDelta(t, 20.0, minPts[0].Min, 0.01)
	assert.InDelta(t, 40.0, minPts[0].Max, 0.01)
	assert.Equal(t, 2, minPts[0].Count)

	hourPts, err := st.PerfHistory().QuerySeries(ctx, store.PerfSeriesQuery{
		Metric: "gpu.util",
		Hours:  168,
	})
	require.NoError(t, err)
	require.Len(t, hourPts, 2)

	_, err = st.OpsEvents().Insert(ctx, store.OpsEvent{
		Timestamp: now.Add(-time.Minute),
		OS:        "linux",
		EventType: "load_ready",
		Model:     "qwen3",
		Detail:    "ready in 1.2s",
		Severity:  "info",
	})
	require.NoError(t, err)
	_, err = st.OpsEvents().Insert(ctx, store.OpsEvent{
		Timestamp: now,
		OS:        "linux",
		EventType: "alert",
		Model:     "",
		Detail:    "gpu temp >= 85",
		Severity:  "warn",
	})
	require.NoError(t, err)

	events, err := st.OpsEvents().List(ctx, store.OpsEventQuery{Limit: 10})
	require.NoError(t, err)
	require.Len(t, events, 2)
	assert.Equal(t, "alert", events[0].EventType)

	pruned, err := st.OpsEvents().Prune(ctx, 1)
	require.NoError(t, err)
	assert.Equal(t, int64(1), pruned)

	remaining, err := st.OpsEvents().List(ctx, store.OpsEventQuery{Limit: 10})
	require.NoError(t, err)
	require.Len(t, remaining, 1)
	assert.Equal(t, "alert", remaining[0].EventType)
}
