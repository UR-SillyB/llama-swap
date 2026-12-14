package store

import (
	"math"
	"sort"
	"time"
)

// TokenMetrics holds token usage and performance metrics. Every upstream's
// numbers are normalized to the meanings below; -1 means not reported.
type TokenMetrics struct {
	// CachedTokens is the part of InputTokens served from the prompt cache
	// instead of being processed.
	CachedTokens int `json:"cache_tokens"`
	// DraftTokens is the number of speculative tokens drafted and
	// DraftAccTokens how many of them were accepted.
	DraftTokens    int `json:"draft_tokens"`
	DraftAccTokens int `json:"draft_acc_tokens"`
	// DraftRounds is the number of speculative decoding rounds. Only some
	// servers report it (e.g. TensorFold); -1 means not reported.
	DraftRounds int `json:"draft_rounds"`
	// InputTokens is the whole prompt, cached tokens included.
	InputTokens int `json:"input_tokens"`
	// OutputTokens is every generated token, reasoning included.
	OutputTokens int `json:"output_tokens"`
	// PromptMs and DecodeMs are the server-reported durations of the
	// prefill and decode phases. Servers that split their timings report
	// them; -1 means not reported.
	PromptMs int `json:"prompt_ms"`
	DecodeMs int `json:"decode_ms"`
	// QueueMs is how long the request waited in the server queue before
	// processing, and CacheRestoreMs how long KV-cache state was restored
	// before prefill. Only Gufo reports either; -1 means not reported.
	QueueMs        int `json:"queue_ms"`
	CacheRestoreMs int `json:"cache_restore_ms"`
	// ReasoningTokens is the reasoning share of OutputTokens.
	ReasoningTokens int `json:"reasoning_tokens"`
	// PromptPerSecond is the prefill rate: uncached prompt tokens
	// (InputTokens - CachedTokens) per second of prompt processing.
	PromptPerSecond float64 `json:"prompt_per_second"`
	// TokensPerSecond is the decode rate: OutputTokens per second of
	// generation, prefill time excluded.
	TokensPerSecond float64 `json:"tokens_per_second"`
}

// ActivityLogEntry represents parsed token statistics from llama-server logs.
type ActivityLogEntry struct {
	ID        int       `json:"id"`
	Timestamp time.Time `json:"timestamp"`
	Src       string    `json:"src"`
	Model     string    `json:"model"`
	// Task is the kind of inference (chat, embedding, ...); see hint.Task.
	Task string `json:"task,omitempty"`
	// Route is "local" or "peer"; PeerID names the peer for peer requests.
	Route           string       `json:"route,omitempty"`
	PeerID          string       `json:"peer_id,omitempty"`
	ReqPath         string       `json:"req_path"`
	RespContentType string       `json:"resp_content_type"`
	RespStatusCode  int          `json:"resp_status_code"`
	Tokens          TokenMetrics `json:"tokens"`
	DurationMs      int          `json:"duration_ms"`
	TtftMs          int          `json:"ttft_ms"`
	QueueMs         int          `json:"queue_ms"`
	ColdLoad        bool         `json:"cold_load"`
	// SpeedEstimated marks a row whose rates llama-swap derived from
	// wall-clock timing because the upstream reported none. Estimates carry
	// their measurement error into every average, so aggregates and the
	// dashboard can separate them from rates the server measured.
	SpeedEstimated bool `json:"speed_estimated"`
	// CaptureID names this row's request/response capture, or is empty
	// when none was taken. A set CaptureID does not guarantee the capture
	// still exists: captures are pruned by size. HasCapture reports that.
	CaptureID  string            `json:"capture_id,omitempty"`
	HasCapture bool              `json:"has_capture"`
	ErrorMsg   string            `json:"error_msg,omitempty"`
	Metadata   map[string]string `json:"metadata,omitempty"`
}

// ActivityFilter narrows which activity rows a query matches. The zero value
// matches every row, and each field is independent: set fields are ANDed.
type ActivityFilter struct {
	Models          []string       // model IN (...); blank entries are ignored, empty matches all models
	ModelScope      []string       // same filter using qualified peer model IDs
	Start           time.Time      // inclusive lower bound on Timestamp; zero is unbounded
	End             time.Time      // inclusive upper bound on Timestamp; zero is unbounded
	BucketZone      *time.Location // graph bucket alignment; nil uses UTC
	MinID           int            // inclusive lower bound on ID; 0 is unbounded
	MaxID           int            // inclusive upper bound on ID; 0 is unbounded
	SrcPrefix       string         // literal source prefix; empty matches every source
	StatusGroup     string         // "error", "2xx", "4xx", "5xx"; empty matches all
	StatusCode      int            // exact HTTP status code; 0 matches all
	Task            string         // exact inference task; empty matches all
	Route           string         // "local" or "peer"; empty matches all
	Search          string         // case-insensitive substring across model, src, path, error
	MinDurationMs   int            // duration_ms >= MinDurationMs; 0 is unbounded
	MaxTokensPerSec float64        // 0 < tokens_per_second <= MaxTokensPerSec; <=0 is unbounded
	HasCapture      *bool          // non-nil filters by presence of capture_id
}

// ActivityQuery selects one page of activity rows.
type ActivityQuery struct {
	ActivityFilter
	Limit int
	Page  int
	Sort  string // sort key from ActivitySortKeys, empty defaults to "id"
	Order string // "asc" or "desc", empty defaults to "desc"
}

// DefaultActivityLimit is the page size used when a query does not set one.
const DefaultActivityLimit = 25

// WithDefaults returns a copy of the query with Page and Limit clamped to
// usable values: Page is at least 1 and Limit defaults to
// DefaultActivityLimit. Repositories apply it before running a query.
func (q ActivityQuery) WithDefaults() ActivityQuery {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.Limit < 1 {
		q.Limit = DefaultActivityLimit
	}
	return q
}

// activitySortKeys whitelists the sortable API keys. Keys mirror the UI
// column ids. Each repository maps them onto its own storage columns, so
// user-supplied sort input never reaches a backend as raw column names.
var activitySortKeys = []string{
	"id",
	"time",
	"model",
	"src",
	"task",
	"req_path",
	"resp_status_code",
	"resp_content_type",
	"cached",
	"prompt",
	"generated",
	"drafted",
	"draft_acc_per_round",
	"draft_per_round",
	"prompt_ms",
	"decode_ms",
	"queue_ms",
	"cache_restore_ms",
	"prompt_speed",
	"gen_speed",
	"ttft",
	"queue",
	"duration",
}

// ActivitySortKeys returns the sort keys accepted by ActivityQuery.Sort.
func ActivitySortKeys() []string {
	return append([]string(nil), activitySortKeys...)
}

// ValidActivitySortKey reports whether key is accepted by ActivityQuery.Sort.
func ValidActivitySortKey(key string) bool {
	for _, k := range activitySortKeys {
		if k == key {
			return true
		}
	}
	return false
}

// ActivityPage is one page of a List result.
type ActivityPage struct {
	Data       []ActivityLogEntry `json:"data"`
	Page       int                `json:"page"`
	Limit      int                `json:"limit"`
	Total      int                `json:"total"`
	TotalPages int                `json:"total_pages"`
}

// TotalPages returns how many pages of size limit are needed for total rows.
// It is zero when there are no rows or the limit is not positive.
func TotalPages(total, limit int) int {
	if total == 0 || limit <= 0 {
		return 0
	}
	return int(math.Ceil(float64(total) / float64(limit)))
}

// ActivityStatsQuery narrows a Stats call. It takes the same filter as the
// activity list so the dashboard totals always describe the rows the table
// shows; an empty filter matches every row.
type ActivityStatsQuery struct {
	ActivityFilter
}

// ActivityStats are aggregate totals and speed histograms over activity rows.
//
// AvgTokensPerSecond and AvgPromptPerSecond are token-weighted: total tokens
// over total generation or prefill time, so one long request counts for what
// it contributed instead of the same share as a one-token reply. The
// per-request averages those weights replace were dominated by short requests,
// whose rates are both extreme and noisy.
type ActivityStats struct {
	TotalRequests      int     `json:"total_requests"`
	SuccessRequests    int     `json:"success_requests"`
	ErrorRequests      int     `json:"error_requests"`
	TotalInputTokens   int     `json:"total_input_tokens"`
	TotalOutputTokens  int     `json:"total_output_tokens"`
	TotalCacheTokens   int     `json:"total_cache_tokens"`
	AvgPromptPerSecond float64 `json:"avg_prompt_per_second"`
	AvgTokensPerSecond float64 `json:"avg_tokens_per_second"`
	AvgTtftMs          float64 `json:"avg_ttft_ms"`
	AvgDurationMs      float64 `json:"avg_duration_ms"`
	P50TokensPerSecond float64 `json:"p50_tokens_per_second"`
	P95TokensPerSecond float64 `json:"p95_tokens_per_second"`
	P50TtftMs          float64 `json:"p50_ttft_ms"`
	// WindowTokensPerSecond is the aggregate decode throughput of the last
	// WindowSeconds of the query's range: output tokens all matching requests
	// produced inside that window, divided by the time they spent decoding
	// there (the union of their intervals). Unlike the per-stream averages
	// above it grows with concurrency; idle gaps do not dilute it.
	WindowSeconds         int     `json:"window_seconds"`
	WindowTokensPerSecond float64 `json:"window_tokens_per_second"`
	// EstimatedRequests counts rows whose speeds llama-swap derived from
	// wall-clock timing because the upstream reported none.
	EstimatedRequests   int            `json:"estimated_requests"`
	PromptHistogram     *HistogramData `json:"prompt_histogram"`
	GenerationHistogram *HistogramData `json:"gen_histogram"`
	TtftHistogram       *HistogramData `json:"ttft_histogram"`
}

// ActivityInspectQuery configures historical request inspection and anomaly
// detection.
type ActivityInspectQuery struct {
	ActivityFilter
	SlowDurationMs int     // requests with duration_ms >= SlowDurationMs are flagged slow (default 10000)
	SlowTPS        float64 // requests with 0 < tokens_per_second <= SlowTPS are flagged slow (default 5.0)
	SampleLimit    int     // max failed/slow rows returned (default 20)
}

type StatusCount struct {
	StatusCode int `json:"status_code"`
	Count      int `json:"count"`
}

type ErrorSummary struct {
	ErrorMsg string    `json:"error_msg"`
	Model    string    `json:"model,omitempty"`
	Count    int       `json:"count"`
	LastSeen time.Time `json:"last_seen"`
}

type ModelActivitySummary struct {
	Model              string  `json:"model"`
	Requests           int     `json:"requests"`
	SuccessCount       int     `json:"success_count"`
	ErrorCount         int     `json:"error_count"`
	ErrorRatePercent   float64 `json:"error_rate_percent"`
	AvgDurationMs      float64 `json:"avg_duration_ms"`
	P95DurationMs      float64 `json:"p95_duration_ms"`
	AvgTtftMs          float64 `json:"avg_ttft_ms"`
	P95TtftMs          float64 `json:"p95_ttft_ms"`
	AvgTokensPerSecond float64 `json:"avg_tokens_per_second"`
	P50TokensPerSecond float64 `json:"p50_tokens_per_second"`
	AvgPromptPerSecond float64 `json:"avg_prompt_per_second"`
	TotalInputTokens   int     `json:"total_input_tokens"`
	TotalOutputTokens  int     `json:"total_output_tokens"`
}

// ActivityInspectReport summarizes historical request health, latency/speed
// distributions, error groupings, and slow/failed anomalies.
type ActivityInspectReport struct {
	AnalyzedAt       time.Time              `json:"analyzed_at"`
	TotalRequests    int                    `json:"total_requests"`
	SuccessRequests  int                    `json:"success_requests"`
	ErrorRequests    int                    `json:"error_requests"`
	ErrorRatePercent float64                `json:"error_rate_percent"`
	SlowRequests     int                    `json:"slow_requests"`
	SlowDurationMs   int                    `json:"slow_duration_ms"`
	SlowTPS          float64                `json:"slow_tps"`
	StatusBreakdown  []StatusCount          `json:"status_breakdown"`
	TopErrors        []ErrorSummary         `json:"top_errors"`
	ModelSummaries   []ModelActivitySummary `json:"model_summaries"`
	FailedSamples    []ActivityLogEntry     `json:"failed_samples"`
	SlowSamples      []ActivityLogEntry     `json:"slow_samples"`
}

// ActivityUsage sums the reported token counts and counts recorded requests.
// Cached tokens are included in input tokens.
type ActivityUsage struct {
	Requests     int64 `json:"requests"`
	HTTPError    int64 `json:"http_errors"`
	InputTokens  int64 `json:"input_tokens"`
	OutputTokens int64 `json:"output_tokens"`
	CacheTokens  int64 `json:"cache_tokens"`
}

func (u *ActivityUsage) Add(other ActivityUsage) {
	u.Requests += other.Requests
	u.HTTPError += other.HTTPError
	u.InputTokens += other.InputTokens
	u.OutputTokens += other.OutputTokens
	u.CacheTokens += other.CacheTokens
}

type ActivityUsageBucket struct {
	Start int64 `json:"start"` // unix seconds
	ActivityUsage
}

type ActivityModelUsage struct {
	Model string `json:"model"`
	ActivityUsage
}

type RecordedActivityModel struct {
	ID     string `json:"id"`
	PeerID string `json:"peer_id,omitempty"`
}

type ActivityOverview struct {
	Start          int64                   `json:"start"` // unix seconds
	End            int64                   `json:"end"`
	BucketSeconds  int64                   `json:"bucket_seconds"`
	Buckets        []ActivityUsageBucket   `json:"buckets"`
	HourlyTokens   []ActivityUsageBucket   `json:"hourly_tokens,omitempty"`
	Models         []ActivityModelUsage    `json:"models"`
	RecordedModels []RecordedActivityModel `json:"recorded_models"`
}

// HistogramData is a binned distribution with percentile summaries.
type HistogramData struct {
	// Bins counts values per bucket, spanning Min..Max.
	Bins []int `json:"bins"`
	// Min and Max are the ends of the binned range — the true extremes, or
	// the p1/p99 window when the distribution was clipped (see NewHistogram).
	Min     float64 `json:"min"`
	Max     float64 `json:"max"`
	BinSize float64 `json:"binSize"`
	P50     float64 `json:"p50"`
	P95     float64 `json:"p95"`
	P99     float64 `json:"p99"`
	// OutLow and OutHigh count values pushed into the first and last bucket
	// because they fall outside a clipped range. A chart labels those two
	// buckets "<" and ">" so the clipping is visible, not silent.
	OutLow  int `json:"out_low"`
	OutHigh int `json:"out_high"`
}

// histogramClipMinLen is how many values a sample needs before NewHistogram
// bins over the p1..p99 range. Small samples are binned over their full range
// as-is: with a handful of values every value is needed to place the bars.
const histogramClipMinLen = 20

// NewHistogram bins values into between 5 and 20 equal-width buckets (Sturges'
// rule) and computes the p50/p95/p99 percentiles. It returns nil for no
// values, and a single bucket with a zero BinSize when every value is equal.
// The input is not modified.
//
// Samples of at least histogramClipMinLen values are binned over p1..p99
// instead of min..max: one 2000-token/s outlier otherwise stretches the axis
// until every ordinary request collapses into the first bucket, and the
// distribution reads as "all in the low bucket". Clipped values are counted in
// the end buckets and reported in OutLow/OutHigh.
func NewHistogram(values []float64) *HistogramData {
	if len(values) == 0 {
		return nil
	}

	sorted := append([]float64(nil), values...)
	sort.Float64s(sorted)
	minVal := sorted[0]
	maxVal := sorted[len(sorted)-1]

	p50 := percentile(sorted, 50)
	p95 := percentile(sorted, 95)
	p99 := percentile(sorted, 99)

	if minVal == maxVal {
		return &HistogramData{
			Bins:    []int{len(values)},
			Min:     minVal,
			Max:     maxVal,
			BinSize: 0,
			P50:     p50,
			P95:     p95,
			P99:     p99,
		}
	}

	const minBins = 5
	const maxBins = 20
	sturges := int(math.Ceil(math.Log2(float64(len(values))))) + 1
	binCount := min(maxBins, max(minBins, sturges))

	lo, hi := histogramRange(sorted)
	binSize := (hi - lo) / float64(binCount)

	bins := make([]int, binCount)
	var outLow, outHigh int
	for _, value := range values {
		switch {
		case value < lo:
			bins[0]++
			outLow++
		case value > hi:
			bins[binCount-1]++
			outHigh++
		default:
			idx := min(int(math.Floor((value-lo)/binSize)), binCount-1)
			bins[idx]++
		}
	}

	return &HistogramData{
		Bins:    bins,
		Min:     lo,
		Max:     hi,
		BinSize: binSize,
		P50:     p50,
		P95:     p95,
		P99:     p99,
		OutLow:  outLow,
		OutHigh: outHigh,
	}
}

// histogramRange returns the value range NewHistogram bins over. Large
// samples use their p1 and p99 *data points* rather than min and max, so an
// outlier cannot stretch the axis. The rank-position value is used instead of
// an interpolated percentile because interpolation overshoots into a sparse
// tail — on a 102-value sample the interpolated p99 can land within 1% of the
// maximum, clipping nothing.
func histogramRange(sorted []float64) (lo, hi float64) {
	lo, hi = sorted[0], sorted[len(sorted)-1]
	if len(sorted) < histogramClipMinLen {
		return lo, hi
	}
	// indexForRank rounds the p-th percentile's rank to the nearest element.
	indexForRank := func(p float64) int {
		rank := (p / 100) * float64(len(sorted)-1)
		return min(len(sorted)-1, max(0, int(math.Round(rank))))
	}
	if low := sorted[indexForRank(1)]; low > lo {
		lo = low
	}
	if high := sorted[indexForRank(99)]; high < hi {
		hi = high
	}
	if hi <= lo {
		return sorted[0], sorted[len(sorted)-1]
	}
	return lo, hi
}

// percentile linearly interpolates the p-th percentile of sorted values.
func percentile(sorted []float64, p float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	if len(sorted) == 1 {
		return sorted[0]
	}
	rank := (p / 100) * float64(len(sorted)-1)
	lower := int(math.Floor(rank))
	upper := int(math.Ceil(rank))
	fraction := rank - float64(lower)
	return sorted[lower] + fraction*(sorted[upper]-sorted[lower])
}
