package sqlite

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/store"
)

type perfHistoryRepository struct {
	db *sql.DB
}

var _ store.PerfHistoryRepository = (*perfHistoryRepository)(nil)

func (r *perfHistoryRepository) WriteSamples(ctx context.Context, samples []store.PerfSampleWrite) error {
	if len(samples) == 0 {
		return nil
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin perf samples tx: %w", err)
	}
	defer tx.Rollback()

	stmt, err := tx.PrepareContext(ctx, `
		INSERT INTO perf_samples (ts, os, host, device_id, metric, val)
		VALUES (?, ?, ?, ?, ?, ?)`)
	if err != nil {
		return fmt.Errorf("prepare insert perf sample: %w", err)
	}
	defer stmt.Close()

	now := time.Now().UTC()
	for _, s := range samples {
		ts := s.Timestamp
		if ts.IsZero() {
			ts = now
		}
		if _, err := stmt.ExecContext(ctx, ts.Unix(), s.OS, s.Host, s.DeviceID, s.Metric, s.Value); err != nil {
			return fmt.Errorf("insert perf sample: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit perf samples: %w", err)
	}
	return nil
}

func (r *perfHistoryRepository) QuerySeries(ctx context.Context, query store.PerfSeriesQuery) ([]store.PerfSeriesPoint, error) {
	hours := query.Hours
	if hours <= 0 {
		if !query.Start.IsZero() && !query.End.IsZero() {
			hours = int(query.End.Sub(query.Start).Hours())
		}
		if hours <= 0 {
			hours = 1
		}
	}

	now := time.Now().UTC()
	end := query.End
	if end.IsZero() {
		end = now
	}
	start := query.Start
	if start.IsZero() {
		start = end.Add(-time.Duration(hours) * time.Hour)
	}

	limit := query.Limit
	if limit <= 0 {
		limit = 5000
	}

	where, args := perfSeriesWhere(query, start.Unix(), end.Unix())

	if hours <= 2 {
		return r.queryRawSeries(ctx, where, args, limit)
	}

	table := "perf_samples_min"
	fallbackBucketSec := int64(60)
	if hours > 48 {
		table = "perf_samples_hour"
		fallbackBucketSec = 3600
	}

	pts, err := r.queryAggTable(ctx, table, where, args, limit)
	if err != nil {
		return nil, err
	}
	if len(pts) > 0 {
		return pts, nil
	}
	// When no rollup rows exist yet (e.g., fresh database), aggregate raw samples on the fly.
	return r.queryBucketedRawSeries(ctx, fallbackBucketSec, where, args, limit)
}

func (r *perfHistoryRepository) queryRawSeries(ctx context.Context, where string, args []any, limit int) ([]store.PerfSeriesPoint, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT ts, os, host, device_id, metric, val, val, val, 1
		FROM perf_samples`+where+`
		ORDER BY ts ASC
		LIMIT ?`,
		append(args, limit)...,
	)
	if err != nil {
		return nil, fmt.Errorf("query raw perf series: %w", err)
	}
	defer rows.Close()
	return scanPerfSeries(rows)
}

func (r *perfHistoryRepository) queryAggTable(ctx context.Context, table, where string, args []any, limit int) ([]store.PerfSeriesPoint, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT ts, os, host, device_id, metric, avg, min, max, cnt
		FROM `+table+where+`
		ORDER BY ts ASC
		LIMIT ?`,
		append(args, limit)...,
	)
	if err != nil {
		return nil, fmt.Errorf("query %s perf series: %w", table, err)
	}
	defer rows.Close()
	return scanPerfSeries(rows)
}

func (r *perfHistoryRepository) queryBucketedRawSeries(ctx context.Context, bucketSec int64, where string, args []any, limit int) ([]store.PerfSeriesPoint, error) {
	rows, err := r.db.QueryContext(ctx, fmt.Sprintf(`
		SELECT (ts / %d) * %d AS bucket_ts, os, MAX(host), device_id, metric, AVG(val), MIN(val), MAX(val), COUNT(*)
		FROM perf_samples%s
		GROUP BY bucket_ts, os, device_id, metric
		ORDER BY bucket_ts ASC
		LIMIT ?`, bucketSec, bucketSec, where),
		append(args, limit)...,
	)
	if err != nil {
		return nil, fmt.Errorf("query bucketed perf series: %w", err)
	}
	defer rows.Close()
	return scanPerfSeries(rows)
}

func scanPerfSeries(rows *sql.Rows) ([]store.PerfSeriesPoint, error) {
	pts := []store.PerfSeriesPoint{}
	for rows.Next() {
		var pt store.PerfSeriesPoint
		var ts int64
		if err := rows.Scan(
			&ts,
			&pt.OS,
			&pt.Host,
			&pt.DeviceID,
			&pt.Metric,
			&pt.Value,
			&pt.Min,
			&pt.Max,
			&pt.Count,
		); err != nil {
			return nil, fmt.Errorf("scan perf series: %w", err)
		}
		pt.Timestamp = time.Unix(ts, 0).UTC()
		pts = append(pts, pt)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("perf series rows: %w", err)
	}
	return pts, nil
}

func perfSeriesWhere(query store.PerfSeriesQuery, startUnix, endUnix int64) (string, []any) {
	conditions := []string{"ts >= ?", "ts <= ?"}
	args := []any{startUnix, endUnix}
	if m := strings.TrimSpace(query.Metric); m != "" {
		conditions = append(conditions, "metric = ?")
		args = append(args, m)
	}
	if osName := strings.TrimSpace(query.OS); osName != "" {
		conditions = append(conditions, "os = ?")
		args = append(args, osName)
	}
	if dev := strings.TrimSpace(query.DeviceID); dev != "" {
		conditions = append(conditions, "device_id = ?")
		args = append(args, dev)
	}
	return " WHERE " + strings.Join(conditions, " AND "), args
}

func (r *perfHistoryRepository) RollupAndPrune(ctx context.Context, rawHours, minuteDays, hourDays int) error {
	if rawHours <= 0 {
		rawHours = 24
	}
	if minuteDays <= 0 {
		minuteDays = 7
	}
	if hourDays <= 0 {
		hourDays = 90
	}

	now := time.Now().UTC()
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin perf rollup tx: %w", err)
	}
	defer tx.Rollback()

	// Roll up raw samples into 1-minute buckets.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO perf_samples_min (ts, os, host, device_id, metric, avg, min, max, cnt)
		SELECT
			(ts / 60) * 60 AS bucket_ts,
			os,
			MAX(host),
			device_id,
			metric,
			AVG(val),
			MIN(val),
			MAX(val),
			COUNT(*)
		FROM perf_samples
		GROUP BY bucket_ts, os, device_id, metric
		ON CONFLICT(ts, os, device_id, metric) DO UPDATE SET
			host = excluded.host,
			avg = excluded.avg,
			min = excluded.min,
			max = excluded.max,
			cnt = excluded.cnt`); err != nil {
		return fmt.Errorf("rollup perf_samples_min: %w", err)
	}

	// Roll up 1-minute buckets into 1-hour buckets.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO perf_samples_hour (ts, os, host, device_id, metric, avg, min, max, cnt)
		SELECT
			(ts / 3600) * 3600 AS bucket_ts,
			os,
			MAX(host),
			device_id,
			metric,
			SUM(avg * cnt) / SUM(cnt),
			MIN(min),
			MAX(max),
			SUM(cnt)
		FROM perf_samples_min
		GROUP BY bucket_ts, os, device_id, metric
		ON CONFLICT(ts, os, device_id, metric) DO UPDATE SET
			host = excluded.host,
			avg = excluded.avg,
			min = excluded.min,
			max = excluded.max,
			cnt = excluded.cnt`); err != nil {
		return fmt.Errorf("rollup perf_samples_hour: %w", err)
	}

	rawCutoff := now.Add(-time.Duration(rawHours) * time.Hour).Unix()
	minCutoff := now.Add(-time.Duration(minuteDays) * 24 * time.Hour).Unix()
	hourCutoff := now.Add(-time.Duration(hourDays) * 24 * time.Hour).Unix()

	if _, err := tx.ExecContext(ctx, `DELETE FROM perf_samples WHERE ts < ?`, rawCutoff); err != nil {
		return fmt.Errorf("prune perf_samples: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM perf_samples_min WHERE ts < ?`, minCutoff); err != nil {
		return fmt.Errorf("prune perf_samples_min: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM perf_samples_hour WHERE ts < ?`, hourCutoff); err != nil {
		return fmt.Errorf("prune perf_samples_hour: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit perf rollup: %w", err)
	}
	return nil
}

type opsEventRepository struct {
	db *sql.DB
}

var _ store.OpsEventRepository = (*opsEventRepository)(nil)

func (r *opsEventRepository) Insert(ctx context.Context, ev store.OpsEvent) (store.OpsEvent, error) {
	if ev.Timestamp.IsZero() {
		ev.Timestamp = time.Now().UTC()
	}
	if strings.TrimSpace(ev.Severity) == "" {
		ev.Severity = "info"
	}
	res, err := r.db.ExecContext(ctx, `
		INSERT INTO ops_events (ts, os, event_type, model, detail, severity)
		VALUES (?, ?, ?, ?, ?, ?)`,
		ev.Timestamp.Unix(), ev.OS, ev.EventType, ev.Model, ev.Detail, ev.Severity,
	)
	if err != nil {
		return store.OpsEvent{}, fmt.Errorf("insert ops event: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return store.OpsEvent{}, fmt.Errorf("insert ops event id: %w", err)
	}
	ev.ID = int(id)
	return ev, nil
}

func (r *opsEventRepository) List(ctx context.Context, query store.OpsEventQuery) ([]store.OpsEvent, error) {
	conditions := []string{}
	args := []any{}
	if t := strings.TrimSpace(query.EventType); t != "" {
		conditions = append(conditions, "event_type = ?")
		args = append(args, t)
	}
	if m := strings.TrimSpace(query.Model); m != "" {
		conditions = append(conditions, "model = ?")
		args = append(args, m)
	}
	if sev := strings.TrimSpace(query.Severity); sev != "" {
		conditions = append(conditions, "severity = ?")
		args = append(args, sev)
	}
	if !query.Since.IsZero() {
		conditions = append(conditions, "ts >= ?")
		args = append(args, query.Since.Unix())
	}

	where := ""
	if len(conditions) > 0 {
		where = " WHERE " + strings.Join(conditions, " AND ")
	}
	limit := query.Limit
	if limit <= 0 {
		limit = 100
	}

	rows, err := r.db.QueryContext(ctx, `
		SELECT id, ts, os, event_type, model, detail, severity
		FROM ops_events`+where+`
		ORDER BY id DESC
		LIMIT ?`,
		append(args, limit)...,
	)
	if err != nil {
		return nil, fmt.Errorf("list ops events: %w", err)
	}
	defer rows.Close()

	events := []store.OpsEvent{}
	for rows.Next() {
		var ev store.OpsEvent
		var ts int64
		if err := rows.Scan(&ev.ID, &ts, &ev.OS, &ev.EventType, &ev.Model, &ev.Detail, &ev.Severity); err != nil {
			return nil, fmt.Errorf("scan ops event: %w", err)
		}
		ev.Timestamp = time.Unix(ts, 0).UTC()
		events = append(events, ev)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("ops event rows: %w", err)
	}
	return events, nil
}

func (r *opsEventRepository) Prune(ctx context.Context, keepRows int) (int64, error) {
	if keepRows <= 0 {
		return 0, nil
	}
	res, err := r.db.ExecContext(ctx, `
		DELETE FROM ops_events
		WHERE id NOT IN (SELECT id FROM ops_events ORDER BY id DESC LIMIT ?)`, keepRows)
	if err != nil {
		return 0, fmt.Errorf("prune ops events: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("prune ops events rows affected: %w", err)
	}
	return n, nil
}
