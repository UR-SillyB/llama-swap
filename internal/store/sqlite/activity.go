package sqlite

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/store"
)

// activityRepository implements store.ActivityRepository over the activity
// table.
type activityRepository struct {
	db *sql.DB
}

var _ store.ActivityRepository = (*activityRepository)(nil)

// Peer requests can be recorded under a short model name. Use the recorded
// peer ID to group those rows with requests that used the qualified name.
const activityModelID = `CASE WHEN peer_id != '' AND instr(model_id, peer_id || '/') != 1
	THEN peer_id || '/' || model_id ELSE model_id END`

// activitySortColumns maps the store's sortable keys onto SQL columns. Only
// these column names ever reach a query; TestActivity_SortColumnsCoverStoreKeys
// checks the map stays in step with store.ActivitySortKeys.
var activitySortColumns = map[string]string{
	"id":                "id",
	"time":              "ts_created",
	"model":             "model_id",
	"src":               "src",
	"task":              "task",
	"req_path":          "req_path",
	"resp_status_code":  "resp_status_code",
	"resp_content_type": "resp_content_type",
	"cached":            "cache_tokens",
	"prompt":            "input_tokens",
	"generated":         "output_tokens",
	"drafted":           "draft_tokens",
	// Computed sort keys: the per-round columns sort by the true ratio
	// (count / rounds); rows without a reported round count (rounds <= 0)
	// sort as 0, the same value the UI shows as a dash.
	"draft_acc_per_round": "CASE WHEN draft_rounds > 0 THEN CAST(draft_acc_tokens AS REAL) / draft_rounds ELSE 0 END",
	"draft_per_round":     "CASE WHEN draft_rounds > 0 THEN CAST(draft_tokens AS REAL) / draft_rounds ELSE 0 END",
	"prompt_ms":           "prompt_ms",
	"decode_ms":           "decode_ms",
	"queue_ms":            "upstream_queue_ms",
	"cache_restore_ms":    "cache_restore_ms",
	"prompt_speed":        "prompt_per_second",
	"gen_speed":           "tokens_per_second",
	"ttft":                "ttft_ms",
	"queue":               "queue_ms",
	"duration":            "duration_ms",
}

func (r *activityRepository) Insert(ctx context.Context, entry store.ActivityLogEntry) (store.ActivityLogEntry, error) {
	if entry.Timestamp.IsZero() {
		entry.Timestamp = time.Now()
	}
	metadataJSON, err := marshalMetadata(entry.Metadata)
	if err != nil {
		return store.ActivityLogEntry{}, err
	}

	coldInt := 0
	if entry.ColdLoad {
		coldInt = 1
	}
	estimatedInt := 0
	if entry.SpeedEstimated {
		estimatedInt = 1
	}

	res, err := r.db.ExecContext(ctx, `
		INSERT INTO activity (
			ts_created, src, model_id, req_path, resp_content_type, resp_status_code,
			cache_tokens, draft_tokens, draft_acc_tokens, draft_rounds, input_tokens, output_tokens,
			prompt_ms, decode_ms, upstream_queue_ms, cache_restore_ms, prompt_per_second, tokens_per_second,
			duration_ms, ttft_ms, queue_ms, cold_load, error_msg, metadata_json,
			task, route, peer_id, reasoning_tokens, capture_id, speed_estimated
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		entry.Timestamp.Unix(),
		entry.Src,
		entry.Model,
		entry.ReqPath,
		entry.RespContentType,
		entry.RespStatusCode,
		entry.Tokens.CachedTokens,
		entry.Tokens.DraftTokens,
		entry.Tokens.DraftAccTokens,
		entry.Tokens.DraftRounds,
		entry.Tokens.InputTokens,
		entry.Tokens.OutputTokens,
		entry.Tokens.PromptMs,
		entry.Tokens.DecodeMs,
		entry.Tokens.QueueMs,
		entry.Tokens.CacheRestoreMs,
		entry.Tokens.PromptPerSecond,
		entry.Tokens.TokensPerSecond,
		entry.DurationMs,
		entry.TtftMs,
		entry.QueueMs,
		coldInt,
		entry.ErrorMsg,
		metadataJSON,
		entry.Task,
		entry.Route,
		entry.PeerID,
		entry.Tokens.ReasoningTokens,
		entry.CaptureID,
		estimatedInt,
	)
	if err != nil {
		return store.ActivityLogEntry{}, fmt.Errorf("insert activity: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return store.ActivityLogEntry{}, fmt.Errorf("insert activity id: %w", err)
	}
	entry.ID = int(id)
	return entry, nil
}

func (r *activityRepository) List(ctx context.Context, query store.ActivityQuery) (store.ActivityPage, error) {
	query = query.WithDefaults()
	offset := (query.Page - 1) * query.Limit

	where, args := activityWhere(query.ActivityFilter)
	var total int
	if err := r.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM activity`+where, args...).Scan(&total); err != nil {
		return store.ActivityPage{}, fmt.Errorf("count activity: %w", err)
	}

	rows, err := r.db.QueryContext(ctx, `
		SELECT
			id, ts_created, src, model_id, req_path, resp_content_type, resp_status_code,
			cache_tokens, draft_tokens, draft_acc_tokens, draft_rounds, input_tokens, output_tokens,
			prompt_ms, decode_ms, upstream_queue_ms, cache_restore_ms, prompt_per_second, tokens_per_second,
			duration_ms, ttft_ms, queue_ms, cold_load, error_msg, metadata_json,
			task, route, peer_id, reasoning_tokens, capture_id, speed_estimated
		FROM activity`+where+activityOrderBy(query)+`
		LIMIT ? OFFSET ?`,
		append(args, query.Limit, offset)...,
	)
	if err != nil {
		return store.ActivityPage{}, fmt.Errorf("list activity: %w", err)
	}
	defer rows.Close()

	entries := []store.ActivityLogEntry{}
	for rows.Next() {
		entry, err := scanActivity(rows)
		if err != nil {
			return store.ActivityPage{}, err
		}
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return store.ActivityPage{}, fmt.Errorf("list activity rows: %w", err)
	}

	return store.ActivityPage{
		Data:       entries,
		Page:       query.Page,
		Limit:      query.Limit,
		Total:      total,
		TotalPages: store.TotalPages(total, query.Limit),
	}, nil
}

// decodeWindow is the span the dashboard's aggregate throughput covers.
const decodeWindow = time.Minute

func (r *activityRepository) Stats(ctx context.Context, query store.ActivityStatsQuery) (store.ActivityStats, error) {
	where, args := activityWhere(query.ActivityFilter)
	row := r.db.QueryRowContext(ctx, `
		SELECT
			COUNT(*),
			COALESCE(SUM(CASE WHEN error_msg = '' AND (resp_status_code = 0 OR resp_status_code < 400) THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN error_msg != '' OR resp_status_code >= 400 THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(input_tokens), 0),
			COALESCE(SUM(output_tokens), 0),
			COALESCE(SUM(CASE WHEN cache_tokens > 0 THEN cache_tokens ELSE 0 END), 0),
			COALESCE(AVG(CASE WHEN duration_ms > 0 THEN duration_ms END), 0),
			COALESCE(SUM(CASE WHEN speed_estimated = 1 THEN 1 ELSE 0 END), 0)
		FROM activity`+where, args...)

	var stats store.ActivityStats
	if err := row.Scan(
		&stats.TotalRequests,
		&stats.SuccessRequests,
		&stats.ErrorRequests,
		&stats.TotalInputTokens,
		&stats.TotalOutputTokens,
		&stats.TotalCacheTokens,
		&stats.AvgDurationMs,
		&stats.EstimatedRequests,
	); err != nil {
		return store.ActivityStats{}, fmt.Errorf("activity stats: %w", err)
	}

	sample, err := r.speedValues(ctx, where, args, statsAnchor(query.ActivityFilter))
	if err != nil {
		return store.ActivityStats{}, err
	}
	// Token-weighted rates: total tokens over the total seconds those rates
	// imply, so a 2000-token generation counts for twenty times what a
	// 100-token one does. A plain mean of per-request rates let a two-token
	// reply at 400 tok/s outvote a long generation at 40 tok/s.
	stats.AvgTokensPerSecond = weightedRate(sample.genTokens, sample.gen)
	stats.AvgPromptPerSecond = weightedRate(sample.uncachedTokens, sample.prompt)
	stats.AvgTtftMs = meanFloat64(sample.ttft)
	stats.P50TokensPerSecond = percentileFloat64(sample.gen, 50)
	stats.P95TokensPerSecond = percentileFloat64(sample.gen, 95)
	stats.P50TtftMs = percentileFloat64(sample.ttft, 50)
	stats.PromptHistogram = store.NewHistogram(sample.prompt)
	stats.GenerationHistogram = store.NewHistogram(sample.gen)
	stats.TtftHistogram = store.NewHistogram(sample.ttft)
	stats.WindowSeconds = int(decodeWindow / time.Second)
	if windowTokens, windowActive := mergedDecodeRate(sample.windowSpans); windowActive > 0 {
		stats.WindowTokensPerSecond = windowTokens / windowActive
	}
	return stats, nil
}

func (r *activityRepository) Overview(ctx context.Context, filter store.ActivityFilter, bucket time.Duration) (store.ActivityOverview, error) {
	seconds := int64(bucket / time.Second)
	start, end := filter.Start.Unix(), filter.End.Unix()
	if seconds < 1 || filter.Start.IsZero() || filter.End.IsZero() || end < start {
		return store.ActivityOverview{}, fmt.Errorf("invalid activity overview window")
	}

	starts := activityBucketStarts(start, end, seconds, filter.BucketZone)
	overview := store.ActivityOverview{
		Start: start, End: end, BucketSeconds: seconds,
		Buckets: activityUsageBuckets(starts),
		Models:  []store.ActivityModelUsage{}, RecordedModels: []store.RecordedActivityModel{},
	}
	queryStarts := starts
	hour := int64(time.Hour / time.Second)
	if seconds > hour && seconds%hour == 0 {
		queryStarts = activityBucketStarts(start, end, hour, filter.BucketZone)
		overview.HourlyTokens = activityUsageBuckets(queryStarts)
	}
	bounds, err := json.Marshal(append(queryStarts, end+1))
	if err != nil {
		return store.ActivityOverview{}, err
	}

	where, args := activityWhere(filter)
	rows, err := r.db.QueryContext(ctx, `
		WITH bounds AS (
			SELECT key AS bucket, value AS lo, LEAD(value) OVER (ORDER BY key) AS hi
			FROM json_each(?)
		)
		SELECT bucket, (`+activityModelID+`) AS qualified_model, COUNT(*),
		       SUM(resp_status_code >= 400), SUM(MAX(input_tokens, 0)),
		       SUM(MAX(output_tokens, 0)), SUM(MAX(MIN(cache_tokens, input_tokens), 0))
		FROM bounds CROSS JOIN activity ON ts_created >= lo AND ts_created < hi`+where+`
		GROUP BY bucket, qualified_model`, append([]any{string(bounds)}, args...)...)
	if err != nil {
		return store.ActivityOverview{}, err
	}
	defer rows.Close()

	byModel := make(map[string]store.ActivityUsage)
	for rows.Next() {
		var bucketIndex int
		var model string
		var usage store.ActivityUsage
		if err := rows.Scan(&bucketIndex, &model, &usage.Requests, &usage.HTTPError,
			&usage.InputTokens, &usage.OutputTokens, &usage.CacheTokens); err != nil {
			return store.ActivityOverview{}, err
		}
		overview.Buckets[activityBucketIndex(starts, max(start, queryStarts[bucketIndex]))].Add(usage)
		if len(overview.HourlyTokens) > 0 {
			overview.HourlyTokens[bucketIndex].Add(usage)
		}
		total := byModel[model]
		total.Add(usage)
		byModel[model] = total
	}
	if err := rows.Err(); err != nil {
		return store.ActivityOverview{}, err
	}
	for model, usage := range byModel {
		overview.Models = append(overview.Models, store.ActivityModelUsage{Model: model, ActivityUsage: usage})
	}
	sort.Slice(overview.Models, func(i, j int) bool {
		return overview.Models[i].Model < overview.Models[j].Model
	})

	overview.RecordedModels, err = r.activityRecordedModels(ctx)
	return overview, err
}

func activityUsageBuckets(starts []int64) []store.ActivityUsageBucket {
	buckets := make([]store.ActivityUsageBucket, len(starts))
	for i, start := range starts {
		buckets[i].Start = start
	}
	return buckets
}

func activityBucketStarts(start, end, seconds int64, zone *time.Location) []int64 {
	if zone == nil {
		zone = time.UTC
	}
	const day = int64(24 * time.Hour / time.Second)
	var starts []int64
	// Start before the window so its first partial bucket keeps its local boundary.
	cursor := start - seconds
	if seconds == day {
		cursor -= day
	}
	for cursor <= end {
		local := time.Unix(cursor, 0).In(zone)
		_, offset := local.Zone()
		wall := cursor + int64(offset)
		remainder := (wall%seconds + seconds) % seconds
		first, last := local.ZoneBounds()
		boundary := remainder == 0
		if !first.IsZero() && cursor == first.Unix() {
			// A clock change can split an hour, but only starts a new day if the date changed.
			previous := local.Add(-time.Second)
			boundary = seconds != day || previous.YearDay() != local.YearDay()
		}
		if boundary {
			if cursor <= start {
				starts = starts[:0]
			}
			starts = append(starts, cursor)
		}
		next := cursor + seconds - remainder
		if !last.IsZero() && last.Unix() > cursor {
			next = min(next, last.Unix())
		}
		cursor = next
	}
	return starts
}

func activityBucketIndex(starts []int64, timestamp int64) int {
	return sort.Search(len(starts), func(i int) bool { return starts[i] > timestamp }) - 1
}

func (r *activityRepository) activityRecordedModels(ctx context.Context) ([]store.RecordedActivityModel, error) {
	catalog, err := r.db.QueryContext(ctx, `
		SELECT (`+activityModelID+`) AS qualified_model, MAX(peer_id)
		FROM activity WHERE model_id != '' GROUP BY qualified_model ORDER BY qualified_model`)
	if err != nil {
		return nil, err
	}
	defer catalog.Close()
	models := []store.RecordedActivityModel{}
	for catalog.Next() {
		var model store.RecordedActivityModel
		if err := catalog.Scan(&model.ID, &model.PeerID); err != nil {
			return nil, err
		}
		models = append(models, model)
	}
	return models, catalog.Err()
}

// statsAnchor ends the aggregate window: the filter's upper bound for a
// historical range, otherwise now.
func statsAnchor(filter store.ActivityFilter) time.Time {
	if !filter.End.IsZero() {
		return filter.End
	}
	return time.Now()
}

// weightedRate returns total tokens per total seconds, where each row
// contributed tokens[i] at a rate of rates[i]. Rows missing either number are
// skipped.
func weightedRate(tokens []int, rates []float64) float64 {
	var tokenSum, seconds float64
	for i, rate := range rates {
		if rate <= 0 || i >= len(tokens) || tokens[i] <= 0 {
			continue
		}
		tokenSum += float64(tokens[i])
		seconds += float64(tokens[i]) / rate
	}
	if seconds <= 0 {
		return 0
	}
	return tokenSum / seconds
}

func meanFloat64(vals []float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	var sum float64
	for _, v := range vals {
		sum += v
	}
	return sum / float64(len(vals))
}

// speedSample holds the per-request values Stats aggregates. Slices are
// parallel where a rate needs its token count to weight it.
type speedSample struct {
	prompt         []float64 // prefill rate per row
	uncachedTokens []int     // prompt tokens that were not cached, parallel to prompt
	gen            []float64 // decode rate per row
	genTokens      []int     // output tokens, parallel to gen
	ttft           []float64
	// windowSpans are the decode intervals of recent rows, clipped to the
	// throughput window; their union is the denominator of the aggregate rate.
	windowSpans []decodeSpan
}

// decodeSpan is the part of one request's decode interval inside the window,
// with the output tokens it produced there.
type decodeSpan struct {
	start  time.Time
	end    time.Time
	tokens float64
}

// speedValues reads speed and TTFT histogram source columns in a single scan.
// Non-positive values mean the metric was not reported and are excluded per column.
func (r *activityRepository) speedValues(ctx context.Context, where string, args []any, anchor time.Time) (speedSample, error) {
	var sample speedSample
	filter := where
	if filter == "" {
		filter = ` WHERE prompt_per_second > 0 OR tokens_per_second > 0 OR ttft_ms > 0`
	} else {
		filter += ` AND (prompt_per_second > 0 OR tokens_per_second > 0 OR ttft_ms > 0)`
	}
	rows, err := r.db.QueryContext(ctx,
		`SELECT prompt_per_second, tokens_per_second, ttft_ms, input_tokens, cache_tokens, output_tokens, ts_created, duration_ms
		FROM activity`+filter, args...)
	if err != nil {
		return sample, fmt.Errorf("activity histogram: %w", err)
	}
	defer rows.Close()

	windowStart := anchor.Add(-decodeWindow)
	for rows.Next() {
		var promptValue, genValue float64
		var ttftValue, inputValue, cacheValue, outputValue, createdValue, durationValue int
		if err := rows.Scan(&promptValue, &genValue, &ttftValue, &inputValue, &cacheValue, &outputValue, &createdValue, &durationValue); err != nil {
			return sample, fmt.Errorf("activity histogram row: %w", err)
		}
		if promptValue > 0 {
			sample.prompt = append(sample.prompt, promptValue)
			sample.uncachedTokens = append(sample.uncachedTokens, inputValue-max(cacheValue, 0))
		}
		if genValue > 0 {
			sample.gen = append(sample.gen, genValue)
			sample.genTokens = append(sample.genTokens, outputValue)
			if span, ok := decodeSpanInWindow(createdValue, durationValue, outputValue, genValue, windowStart, anchor); ok {
				sample.windowSpans = append(sample.windowSpans, span)
			}
		}
		if ttftValue > 0 {
			sample.ttft = append(sample.ttft, float64(ttftValue))
		}
	}
	return sample, rows.Err()
}

// decodeSpanInWindow attributes a request's output tokens and decode interval
// to the part overlapping [windowStart, anchor]. The interval is reconstructed
// from the measured rate instead of duration_ms, which also covers queueing and
// prefill.
func decodeSpanInWindow(createdUnix, durationMs, outputTokens int, rate float64, windowStart, anchor time.Time) (decodeSpan, bool) {
	if outputTokens <= 0 || rate <= 0 {
		return decodeSpan{}, false
	}
	decodeSeconds := float64(outputTokens) / rate
	end := time.Unix(int64(createdUnix), 0).Add(time.Duration(durationMs) * time.Millisecond)
	start := end.Add(-time.Duration(decodeSeconds * float64(time.Second)))
	if start.Before(windowStart) {
		start = windowStart
	}
	if end.After(anchor) {
		end = anchor
	}
	if !end.After(start) {
		return decodeSpan{}, false
	}
	overlap := end.Sub(start).Seconds()
	return decodeSpan{start: start, end: end, tokens: float64(outputTokens) * overlap / decodeSeconds}, true
}

// mergedDecodeRate returns the token total of spans over the length of their
// union: concurrent requests add tokens without adding time, and idle gaps
// never dilute the rate.
func mergedDecodeRate(spans []decodeSpan) (tokens, active float64) {
	if len(spans) == 0 {
		return 0, 0
	}
	sorted := append([]decodeSpan(nil), spans...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].start.Before(sorted[j].start) })
	for _, span := range sorted {
		tokens += span.tokens
	}
	currentStart, currentEnd := sorted[0].start, sorted[0].end
	for _, span := range sorted[1:] {
		if span.start.After(currentEnd) {
			active += currentEnd.Sub(currentStart).Seconds()
			currentStart, currentEnd = span.start, span.end
			continue
		}
		if span.end.After(currentEnd) {
			currentEnd = span.end
		}
	}
	active += currentEnd.Sub(currentStart).Seconds()
	return tokens, active
}

func (r *activityRepository) Prune(ctx context.Context, maxRows int) error {
	if maxRows <= 0 {
		return nil
	}
	// AUTOINCREMENT ids are monotonic and never reused, so the rows beyond
	// the newest maxRows are exactly those with id <= MAX(id) - maxRows.
	// One statement keeps the per-insert prune cheap; if ids ever become
	// sparse this retains fewer than maxRows rows, which is fine for a
	// bounded recent-activity cap.
	if _, err := r.db.ExecContext(ctx,
		`DELETE FROM activity WHERE id <= (SELECT MAX(id) FROM activity) - ?`, maxRows,
	); err != nil {
		return fmt.Errorf("prune activity: %w", err)
	}
	return nil
}

// activityOrderBy builds a safe ORDER BY clause from the query's sort key and
// direction. Unknown sort keys fall back to "id". A secondary "id" sort keeps
// pagination stable when the primary column has duplicate values.
func activityOrderBy(query store.ActivityQuery) string {
	column, ok := activitySortColumns[query.Sort]
	if !ok {
		column = "id"
	}
	direction := "DESC"
	if strings.EqualFold(query.Order, "asc") {
		direction = "ASC"
	}
	if column == "id" {
		return " ORDER BY id " + direction
	}
	return " ORDER BY " + column + " " + direction + ", id " + direction
}

// activityWhere builds a parameterized WHERE clause from a filter. It returns
// an empty string when nothing is filtered. Callers append further conditions
// with " AND ...", so the clause is always a single unparenthesized conjunction.
func activityWhere(filter store.ActivityFilter) (string, []any) {
	var conditions []string
	var args []any

	addModels := func(column string, values []string) {
		models := make([]string, 0, len(values))
		for _, model := range values {
			if model = strings.TrimSpace(model); model != "" {
				models = append(models, model)
			}
		}
		if len(models) == 0 {
			return
		}
		placeholders := strings.TrimSuffix(strings.Repeat("?, ", len(models)), ", ")
		conditions = append(conditions, column+" IN ("+placeholders+")")
		for _, model := range models {
			args = append(args, model)
		}
	}
	addModels("model_id", filter.Models)
	addModels("("+activityModelID+")", filter.ModelScope)

	if !filter.Start.IsZero() {
		conditions = append(conditions, "ts_created >= ?")
		args = append(args, filter.Start.Unix())
	}
	if !filter.End.IsZero() {
		conditions = append(conditions, "ts_created <= ?")
		args = append(args, filter.End.Unix())
	}
	if filter.MinID > 0 {
		conditions = append(conditions, "id >= ?")
		args = append(args, filter.MinID)
	}
	if filter.MaxID > 0 {
		conditions = append(conditions, "id <= ?")
		args = append(args, filter.MaxID)
	}
	if filter.SrcPrefix != "" {
		// A bounded lexical range is a literal prefix match (SQL wildcard
		// characters remain data) and can use idx_activity_src_created_id.
		conditions = append(conditions, "src >= ? AND src < ?")
		args = append(args, filter.SrcPrefix, filter.SrcPrefix+"\U0010FFFF")
	}
	if filter.StatusCode > 0 {
		conditions = append(conditions, "resp_status_code = ?")
		args = append(args, filter.StatusCode)
	} else if filter.StatusGroup != "" {
		switch strings.ToLower(strings.TrimSpace(filter.StatusGroup)) {
		case "error":
			conditions = append(conditions, "(resp_status_code >= 400 OR error_msg != '')")
		case "2xx":
			conditions = append(conditions, "(resp_status_code >= 200 AND resp_status_code < 300 AND error_msg = '')")
		case "4xx":
			conditions = append(conditions, "(resp_status_code >= 400 AND resp_status_code < 500)")
		case "5xx":
			conditions = append(conditions, "resp_status_code >= 500")
		}
	}
	if task := strings.TrimSpace(filter.Task); task != "" {
		conditions = append(conditions, "task = ?")
		args = append(args, task)
	}
	if route := strings.TrimSpace(filter.Route); route != "" {
		conditions = append(conditions, "route = ?")
		args = append(args, route)
	}
	if q := strings.TrimSpace(filter.Search); q != "" {
		escaped := escapeLike(strings.ToLower(q))
		pattern := "%" + escaped + "%"
		conditions = append(conditions, "(LOWER(model_id) LIKE ? ESCAPE '\\' OR LOWER(src) LIKE ? ESCAPE '\\' OR LOWER(req_path) LIKE ? ESCAPE '\\' OR LOWER(error_msg) LIKE ? ESCAPE '\\')")
		args = append(args, pattern, pattern, pattern, pattern)
	}
	if filter.MinDurationMs > 0 {
		conditions = append(conditions, "duration_ms >= ?")
		args = append(args, filter.MinDurationMs)
	}
	if filter.MaxTokensPerSec > 0 {
		conditions = append(conditions, "(tokens_per_second > 0 AND tokens_per_second <= ?)")
		args = append(args, filter.MaxTokensPerSec)
	}
	if filter.HasCapture != nil {
		if *filter.HasCapture {
			conditions = append(conditions, "capture_id != ''")
		} else {
			conditions = append(conditions, "capture_id = ''")
		}
	}

	if len(conditions) == 0 {
		return "", nil
	}
	return " WHERE " + strings.Join(conditions, " AND "), args
}

func escapeLike(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}

func marshalMetadata(metadata map[string]string) (string, error) {
	if len(metadata) == 0 {
		return "", nil
	}
	data, err := json.Marshal(metadata)
	if err != nil {
		return "", fmt.Errorf("marshal activity metadata: %w", err)
	}
	return string(data), nil
}

type activityScanner interface {
	Scan(dest ...any) error
}

func scanActivity(scanner activityScanner) (store.ActivityLogEntry, error) {
	var entry store.ActivityLogEntry
	var ts int64
	var coldInt int
	var estimatedInt int
	var metadataJSON string
	if err := scanner.Scan(
		&entry.ID,
		&ts,
		&entry.Src,
		&entry.Model,
		&entry.ReqPath,
		&entry.RespContentType,
		&entry.RespStatusCode,
		&entry.Tokens.CachedTokens,
		&entry.Tokens.DraftTokens,
		&entry.Tokens.DraftAccTokens,
		&entry.Tokens.DraftRounds,
		&entry.Tokens.InputTokens,
		&entry.Tokens.OutputTokens,
		&entry.Tokens.PromptMs,
		&entry.Tokens.DecodeMs,
		&entry.Tokens.QueueMs,
		&entry.Tokens.CacheRestoreMs,
		&entry.Tokens.PromptPerSecond,
		&entry.Tokens.TokensPerSecond,
		&entry.DurationMs,
		&entry.TtftMs,
		&entry.QueueMs,
		&coldInt,
		&entry.ErrorMsg,
		&metadataJSON,
		&entry.Task,
		&entry.Route,
		&entry.PeerID,
		&entry.Tokens.ReasoningTokens,
		&entry.CaptureID,
		&estimatedInt,
	); err != nil {
		return store.ActivityLogEntry{}, fmt.Errorf("scan activity: %w", err)
	}
	entry.ColdLoad = coldInt != 0
	entry.SpeedEstimated = estimatedInt != 0
	entry.Timestamp = time.Unix(ts, 0)
	if metadataJSON != "" {
		if err := json.Unmarshal([]byte(metadataJSON), &entry.Metadata); err != nil {
			return store.ActivityLogEntry{}, fmt.Errorf("unmarshal activity metadata: %w", err)
		}
	}
	return entry, nil
}

func (r *activityRepository) Delete(ctx context.Context, filter store.ActivityFilter) (int64, error) {
	where, args := activityWhere(filter)
	res, err := r.db.ExecContext(ctx, `DELETE FROM activity`+where, args...)
	if err != nil {
		return 0, fmt.Errorf("delete activity: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("delete activity rows affected: %w", err)
	}
	return n, nil
}

func (r *activityRepository) Inspect(ctx context.Context, query store.ActivityInspectQuery) (store.ActivityInspectReport, error) {
	if query.SlowDurationMs <= 0 {
		query.SlowDurationMs = 10_000
	}
	if query.SlowTPS <= 0 {
		query.SlowTPS = 5.0
	}
	if query.SampleLimit <= 0 {
		query.SampleLimit = 20
	}

	where, args := activityWhere(query.ActivityFilter)
	rows, err := r.db.QueryContext(ctx, `
		SELECT
			id, ts_created, src, model_id, req_path, resp_content_type, resp_status_code,
			cache_tokens, draft_tokens, draft_acc_tokens, draft_rounds, input_tokens, output_tokens,
			prompt_ms, decode_ms, upstream_queue_ms, cache_restore_ms, prompt_per_second, tokens_per_second,
			duration_ms, ttft_ms, queue_ms, cold_load, error_msg, metadata_json,
			task, route, peer_id, reasoning_tokens, capture_id, speed_estimated
		FROM activity`+where+`
		ORDER BY id DESC`, args...)
	if err != nil {
		return store.ActivityInspectReport{}, fmt.Errorf("inspect activity: %w", err)
	}
	defer rows.Close()

	report := store.ActivityInspectReport{
		AnalyzedAt:      time.Now().UTC(),
		SlowDurationMs:  query.SlowDurationMs,
		SlowTPS:         query.SlowTPS,
		StatusBreakdown: []store.StatusCount{},
		TopErrors:       []store.ErrorSummary{},
		ModelSummaries:  []store.ModelActivitySummary{},
		FailedSamples:   []store.ActivityLogEntry{},
		SlowSamples:     []store.ActivityLogEntry{},
	}

	statusCounts := make(map[int]int)
	type errKey struct{ msg, model string }
	errMap := make(map[errKey]*store.ErrorSummary)

	type modelAcc struct {
		summary   store.ModelActivitySummary
		durations []float64
		ttfts     []float64
		genSpeeds []float64
		genTokens []int // output tokens, parallel to genSpeeds
		pSpeeds   []float64
	}
	modelsMap := make(map[string]*modelAcc)

	for rows.Next() {
		entry, err := scanActivity(rows)
		if err != nil {
			return store.ActivityInspectReport{}, err
		}
		report.TotalRequests++
		isErr := entry.ErrorMsg != "" || entry.RespStatusCode >= 400
		if isErr {
			report.ErrorRequests++
			if len(report.FailedSamples) < query.SampleLimit {
				report.FailedSamples = append(report.FailedSamples, entry)
			}
			errText := strings.TrimSpace(entry.ErrorMsg)
			if errText == "" {
				errText = fmt.Sprintf("HTTP %d", entry.RespStatusCode)
			}
			k := errKey{msg: errText, model: entry.Model}
			es := errMap[k]
			if es == nil {
				es = &store.ErrorSummary{ErrorMsg: errText, Model: entry.Model, LastSeen: entry.Timestamp}
				errMap[k] = es
			}
			es.Count++
			if entry.Timestamp.After(es.LastSeen) {
				es.LastSeen = entry.Timestamp
			}
		} else {
			report.SuccessRequests++
		}

		// Slow means the model was slow, not that the client waited in line:
		// queue and cold-load time is not generation, and one model swap
		// would otherwise flag an ordinary request as slow. Queue waits stay
		// visible as queue_ms on the row itself.
		generatingMs := entry.DurationMs - entry.QueueMs
		isSlow := generatingMs >= query.SlowDurationMs ||
			(entry.Tokens.TokensPerSecond > 0 && entry.Tokens.TokensPerSecond <= query.SlowTPS)
		if isSlow {
			report.SlowRequests++
			if len(report.SlowSamples) < query.SampleLimit {
				report.SlowSamples = append(report.SlowSamples, entry)
			}
		}

		if entry.RespStatusCode > 0 {
			statusCounts[entry.RespStatusCode]++
		}

		ma := modelsMap[entry.Model]
		if ma == nil {
			ma = &modelAcc{summary: store.ModelActivitySummary{Model: entry.Model}}
			modelsMap[entry.Model] = ma
		}
		ma.summary.Requests++
		if isErr {
			ma.summary.ErrorCount++
		} else {
			ma.summary.SuccessCount++
		}
		if entry.Tokens.InputTokens > 0 {
			ma.summary.TotalInputTokens += entry.Tokens.InputTokens
		}
		if entry.Tokens.OutputTokens > 0 {
			ma.summary.TotalOutputTokens += entry.Tokens.OutputTokens
		}
		if entry.DurationMs > 0 {
			ma.durations = append(ma.durations, float64(entry.DurationMs))
		}
		if entry.TtftMs > 0 {
			ma.ttfts = append(ma.ttfts, float64(entry.TtftMs))
		}
		if entry.Tokens.TokensPerSecond > 0 {
			ma.genSpeeds = append(ma.genSpeeds, entry.Tokens.TokensPerSecond)
			ma.genTokens = append(ma.genTokens, entry.Tokens.OutputTokens)
		}
		if entry.Tokens.PromptPerSecond > 0 {
			ma.pSpeeds = append(ma.pSpeeds, entry.Tokens.PromptPerSecond)
		}
	}
	if err := rows.Err(); err != nil {
		return store.ActivityInspectReport{}, fmt.Errorf("inspect activity rows: %w", err)
	}

	if report.TotalRequests > 0 {
		report.ErrorRatePercent = float64(report.ErrorRequests) / float64(report.TotalRequests) * 100.0
	}

	for code, count := range statusCounts {
		report.StatusBreakdown = append(report.StatusBreakdown, store.StatusCount{StatusCode: code, Count: count})
	}
	sortIntsAndStatus(report.StatusBreakdown)

	for _, es := range errMap {
		report.TopErrors = append(report.TopErrors, *es)
	}
	sortErrorSummaries(report.TopErrors)
	if len(report.TopErrors) > query.SampleLimit {
		report.TopErrors = report.TopErrors[:query.SampleLimit]
	}

	for _, ma := range modelsMap {
		s := ma.summary
		if s.Requests > 0 {
			s.ErrorRatePercent = float64(s.ErrorCount) / float64(s.Requests) * 100.0
		}
		s.AvgDurationMs = meanFloat64(ma.durations)
		s.P95DurationMs = percentileFloat64(ma.durations, 95)
		s.AvgTtftMs = meanFloat64(ma.ttfts)
		s.P95TtftMs = percentileFloat64(ma.ttfts, 95)
		// Token-weighted, matching ActivityStats.AvgTokensPerSecond.
		s.AvgTokensPerSecond = weightedRate(ma.genTokens, ma.genSpeeds)
		s.P50TokensPerSecond = percentileFloat64(ma.genSpeeds, 50)
		s.AvgPromptPerSecond = meanFloat64(ma.pSpeeds)
		report.ModelSummaries = append(report.ModelSummaries, s)
	}
	sortModelSummaries(report.ModelSummaries)

	return report, nil
}

func sortIntsAndStatus(list []store.StatusCount) {
	sort.Slice(list, func(i, j int) bool {
		return list[i].StatusCode < list[j].StatusCode
	})
}

func sortErrorSummaries(list []store.ErrorSummary) {
	sort.Slice(list, func(i, j int) bool {
		if list[i].Count != list[j].Count {
			return list[i].Count > list[j].Count
		}
		return list[i].LastSeen.After(list[j].LastSeen)
	})
}

func sortModelSummaries(list []store.ModelActivitySummary) {
	sort.Slice(list, func(i, j int) bool {
		if list[i].Requests != list[j].Requests {
			return list[i].Requests > list[j].Requests
		}
		return list[i].Model < list[j].Model
	})
}

func percentileFloat64(vals []float64, p float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	sorted := append([]float64(nil), vals...)
	sort.Float64s(sorted)
	if len(sorted) == 1 {
		return sorted[0]
	}
	rank := (p / 100.0) * float64(len(sorted)-1)
	lo := int(rank)
	hi := lo + 1
	if hi >= len(sorted) {
		return sorted[len(sorted)-1]
	}
	frac := rank - float64(lo)
	return sorted[lo] + frac*(sorted[hi]-sorted[lo])
}
