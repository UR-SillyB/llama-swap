package store

import (
	"math"
	"testing"
)

func near(got, want float64) bool {
	return math.Abs(got-want) < 1e-9
}

func TestActivityQuery_WithDefaults(t *testing.T) {
	tests := []struct {
		name      string
		in        ActivityQuery
		wantPage  int
		wantLimit int
	}{
		{"zero value", ActivityQuery{}, 1, DefaultActivityLimit},
		{"negative", ActivityQuery{Page: -3, Limit: -1}, 1, DefaultActivityLimit},
		{"set values kept", ActivityQuery{Page: 4, Limit: 7}, 4, 7},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := tt.in.WithDefaults()
			if got.Page != tt.wantPage || got.Limit != tt.wantLimit {
				t.Fatalf("WithDefaults() = page %d limit %d, want %d and %d", got.Page, got.Limit, tt.wantPage, tt.wantLimit)
			}
		})
	}

	// Filter and sort fields must pass through untouched.
	in := ActivityQuery{ActivityFilter: ActivityFilter{Models: []string{"m"}, MinID: 2}, Sort: "time", Order: "asc"}
	got := in.WithDefaults()
	if got.Sort != "time" || got.Order != "asc" || got.MinID != 2 || len(got.Models) != 1 {
		t.Fatalf("WithDefaults() dropped fields: %+v", got)
	}
}

func TestActivity_SortKeys(t *testing.T) {
	keys := ActivitySortKeys()
	if len(keys) == 0 {
		t.Fatal("no sort keys")
	}
	for _, key := range keys {
		if !ValidActivitySortKey(key) {
			t.Fatalf("ValidActivitySortKey(%q) = false", key)
		}
	}
	for _, key := range []string{"", "bogus", "ID", "ts_created; DROP TABLE activity"} {
		if ValidActivitySortKey(key) {
			t.Fatalf("ValidActivitySortKey(%q) = true", key)
		}
	}

	// The returned slice is a copy: mutating it must not change the whitelist.
	keys[0] = "mutated"
	if ValidActivitySortKey("mutated") {
		t.Fatal("ActivitySortKeys() exposes the internal whitelist")
	}
}

func TestActivity_TotalPages(t *testing.T) {
	tests := []struct {
		total, limit, want int
	}{
		{0, 10, 0},
		{5, 0, 0},
		{5, -1, 0},
		{1, 10, 1},
		{10, 10, 1},
		{11, 10, 2},
		{25, 10, 3},
	}
	for _, tt := range tests {
		if got := TotalPages(tt.total, tt.limit); got != tt.want {
			t.Errorf("TotalPages(%d, %d) = %d, want %d", tt.total, tt.limit, got, tt.want)
		}
	}
}

func TestActivity_NewHistogram(t *testing.T) {
	if got := NewHistogram(nil); got != nil {
		t.Fatalf("NewHistogram(nil) = %+v, want nil", got)
	}

	same := NewHistogram([]float64{7, 7, 7})
	if same == nil || len(same.Bins) != 1 || same.Bins[0] != 3 || same.BinSize != 0 || same.Min != 7 || same.Max != 7 {
		t.Fatalf("all-equal histogram = %+v", same)
	}
	if same.P50 != 7 || same.P95 != 7 || same.P99 != 7 {
		t.Fatalf("all-equal percentiles = %+v", same)
	}

	values := []float64{30, 10, 20, 40}
	h := NewHistogram(values)
	if h == nil {
		t.Fatal("nil histogram")
	}
	// Sturges' rule gives 3 bins for 4 values; the minimum is 5.
	if len(h.Bins) != 5 {
		t.Fatalf("bins = %v, want 5 buckets", h.Bins)
	}
	if h.Min != 10 || h.Max != 40 || h.BinSize != 6 {
		t.Fatalf("range = min %v max %v size %v", h.Min, h.Max, h.BinSize)
	}
	count := 0
	for _, n := range h.Bins {
		count += n
	}
	if count != len(values) {
		t.Fatalf("bins %v hold %d values, want %d", h.Bins, count, len(values))
	}
	// The max value lands in the last bucket instead of overflowing.
	if h.Bins[len(h.Bins)-1] != 1 {
		t.Fatalf("max value not in last bucket: %v", h.Bins)
	}
	// Linear interpolation: p50 of 10,20,30,40 is 25.
	if !near(h.P50, 25) || !near(h.P95, 38.5) || !near(h.P99, 39.7) {
		t.Fatalf("percentiles = p50 %v p95 %v p99 %v", h.P50, h.P95, h.P99)
	}
	// Input must not be sorted in place.
	if values[0] != 30 {
		t.Fatalf("input was modified: %v", values)
	}
}

// A large sample is binned over p1..p99, not min..max: one extreme outlier
// must not stretch the axis until every ordinary value collapses into the
// first bucket. Clipped values land in the end buckets and are reported.
func TestActivity_NewHistogramClipsOutliers(t *testing.T) {
	values := make([]float64, 0, 102)
	for i := 0; i < 100; i++ {
		values = append(values, float64(40+i)) // a tight band from 40..139
	}
	values = append(values, 0.1, 5000) // a slow and a fast outlier

	h := NewHistogram(values)
	if h == nil {
		t.Fatal("nil histogram")
	}
	// The binned range sits on the bulk, far short of the true extremes.
	if h.Max > 200 {
		t.Fatalf("clipped Max = %v, expected near the bulk, not 5000", h.Max)
	}
	if h.Min < 30 {
		t.Fatalf("clipped Min = %v, expected near the bulk, not 0.1", h.Min)
	}
	if h.OutHigh != 1 {
		t.Fatalf("fast outlier count in OutHigh = %d, want 1: %+v", h.OutHigh, h)
	}
	if h.OutLow != 1 {
		t.Fatalf("slow outlier count in OutLow = %d, want 1: %+v", h.OutLow, h)
	}
	// The bulk is spread across several buckets, not stacked in one.
	filled := 0
	total := 0
	for _, n := range h.Bins {
		if n > 0 {
			filled++
		}
		total += n
	}
	if filled < 3 {
		t.Fatalf("only %d buckets filled; clipping failed to spread the bulk: %v", filled, h.Bins)
	}
	if total != len(values) {
		t.Fatalf("bins hold %d values, want %d", total, len(values))
	}
}

// A small sample is binned over its full range so no value is hidden.
func TestActivity_NewHistogramSmallSampleNotClipped(t *testing.T) {
	h := NewHistogram([]float64{5, 10, 15, 20, 25})
	if h == nil {
		t.Fatal("nil histogram")
	}
	if h.Min != 5 || h.Max != 25 {
		t.Fatalf("small sample should keep its full range: min %v max %v", h.Min, h.Max)
	}
	if h.OutLow != 0 || h.OutHigh != 0 {
		t.Fatalf("small sample reported clipping: out_low %v out_high %v", h.OutLow, h.OutHigh)
	}
}
