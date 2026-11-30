-- +goose Up
CREATE TABLE IF NOT EXISTS perf_samples (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	ts INTEGER NOT NULL,
	os TEXT NOT NULL,
	host TEXT NOT NULL DEFAULT '',
	device_id TEXT NOT NULL,
	metric TEXT NOT NULL,
	val REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_perf_samples_lookup ON perf_samples(metric, os, ts);

CREATE TABLE IF NOT EXISTS perf_samples_min (
	ts INTEGER NOT NULL,
	os TEXT NOT NULL,
	host TEXT NOT NULL DEFAULT '',
	device_id TEXT NOT NULL,
	metric TEXT NOT NULL,
	avg REAL NOT NULL,
	min REAL NOT NULL,
	max REAL NOT NULL,
	cnt INTEGER NOT NULL,
	PRIMARY KEY (ts, os, device_id, metric)
);

CREATE INDEX IF NOT EXISTS idx_perf_min_lookup ON perf_samples_min(metric, os, ts);

CREATE TABLE IF NOT EXISTS perf_samples_hour (
	ts INTEGER NOT NULL,
	os TEXT NOT NULL,
	host TEXT NOT NULL DEFAULT '',
	device_id TEXT NOT NULL,
	metric TEXT NOT NULL,
	avg REAL NOT NULL,
	min REAL NOT NULL,
	max REAL NOT NULL,
	cnt INTEGER NOT NULL,
	PRIMARY KEY (ts, os, device_id, metric)
);

CREATE INDEX IF NOT EXISTS idx_perf_hour_lookup ON perf_samples_hour(metric, os, ts);

CREATE TABLE IF NOT EXISTS ops_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	ts INTEGER NOT NULL,
	os TEXT NOT NULL,
	event_type TEXT NOT NULL,
	model TEXT NOT NULL DEFAULT '',
	detail TEXT NOT NULL DEFAULT '',
	severity TEXT NOT NULL DEFAULT 'info'
);

CREATE INDEX IF NOT EXISTS idx_ops_events_ts ON ops_events(ts DESC);
CREATE INDEX IF NOT EXISTS idx_ops_events_type ON ops_events(event_type, ts DESC);

-- +goose Down
DROP INDEX IF EXISTS idx_ops_events_type;
DROP INDEX IF EXISTS idx_ops_events_ts;
DROP TABLE IF EXISTS ops_events;
DROP INDEX IF EXISTS idx_perf_hour_lookup;
DROP TABLE IF EXISTS perf_samples_hour;
DROP INDEX IF EXISTS idx_perf_min_lookup;
DROP TABLE IF EXISTS perf_samples_min;
DROP INDEX IF EXISTS idx_perf_samples_lookup;
DROP TABLE IF EXISTS perf_samples;
