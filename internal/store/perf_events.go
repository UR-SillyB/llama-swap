package store

import (
	"context"
	"time"
)

// PerfSampleWrite describes one performance sample persisted to SQLite.
type PerfSampleWrite struct {
	Timestamp time.Time `json:"timestamp"`
	OS        string    `json:"os"`
	Host      string    `json:"host,omitempty"`
	DeviceID  string    `json:"device_id"`
	Metric    string    `json:"metric"`
	Value     float64   `json:"value"`
}

// PerfSeriesPoint is one point returned by PerfHistoryRepository.QuerySeries.
type PerfSeriesPoint struct {
	Timestamp time.Time `json:"timestamp"`
	OS        string    `json:"os"`
	Host      string    `json:"host,omitempty"`
	DeviceID  string    `json:"device_id"`
	Metric    string    `json:"metric"`
	Value     float64   `json:"value"`
	Min       float64   `json:"min"`
	Max       float64   `json:"max"`
	Count     int       `json:"count"`
}

// PerfSeriesQuery selects time-series performance points across raw, 1-minute,
// or 1-hour rollup tables.
type PerfSeriesQuery struct {
	Metric   string
	OS       string
	DeviceID string
	Hours    int
	Start    time.Time
	End      time.Time
	Limit    int
}

// PerfHistoryRepository stores and queries long-term system and GPU metrics.
type PerfHistoryRepository interface {
	WriteSamples(ctx context.Context, samples []PerfSampleWrite) error
	QuerySeries(ctx context.Context, query PerfSeriesQuery) ([]PerfSeriesPoint, error)
	RollupAndPrune(ctx context.Context, rawHours, minuteDays, hourDays int) error
}

// OpsEvent records a structured operational lifecycle event.
type OpsEvent struct {
	ID        int       `json:"id"`
	Timestamp time.Time `json:"timestamp"`
	OS        string    `json:"os"`
	EventType string    `json:"event_type"`
	Model     string    `json:"model,omitempty"`
	Detail    string    `json:"detail,omitempty"`
	Severity  string    `json:"severity"`
}

// OpsEventQuery filters recent operational events.
type OpsEventQuery struct {
	EventType string
	Model     string
	Severity  string
	Since     time.Time
	Limit     int
}

// OpsEventRepository persists and queries structured operational events.
type OpsEventRepository interface {
	Insert(ctx context.Context, event OpsEvent) (OpsEvent, error)
	List(ctx context.Context, query OpsEventQuery) ([]OpsEvent, error)
	Prune(ctx context.Context, keepRows int) (int64, error)
}
