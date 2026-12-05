package process

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/event"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

// maxLoadingMessageLen caps the loading message an upstream reports, in
// characters. It is shown in the UI and resent on every progress update.
const maxLoadingMessageLen = 1024

// maxProgressBodyLen is the largest health check body parsed for loading
// progress. A progress report is a few dozen bytes; anything much bigger is
// not one.
const maxProgressBodyLen = 64 * 1024

// LoadingProgress is what an upstream reported about its own startup.
type LoadingProgress struct {
	// Progress is the fraction loaded, from 0 to 1, when reported.
	Progress *float64
	// LoadedGiB is the amount of weights the upstream has loaded, when reported.
	LoadedGiB *float64
	// Message describes the current loading step, when reported.
	Message string
}

func (lp *LoadingProgress) equal(o *LoadingProgress) bool {
	if lp == nil || o == nil {
		return lp == o
	}
	if lp.Message != o.Message || (lp.Progress == nil) != (o.Progress == nil) || (lp.LoadedGiB == nil) != (o.LoadedGiB == nil) {
		return false
	}
	return (lp.Progress == nil || *lp.Progress == *o.Progress) && (lp.LoadedGiB == nil || *lp.LoadedGiB == *o.LoadedGiB)
}

type healthPayload struct {
	Status   string          `json:"status"`
	Loaded   *bool           `json:"loaded"`
	Loading  *bool           `json:"loading"`
	Progress *float64        `json:"progress"`
	Percent  *float64        `json:"percent"`
	Message  *string         `json:"message"`
	Service  json.RawMessage `json:"service"`
	Model    json.RawMessage `json:"model"`
}

func parseHealthPayload(body []byte) healthPayload {
	if len(body) == 0 || len(body) > maxProgressBodyLen {
		return healthPayload{}
	}
	var raw healthPayload
	if err := json.Unmarshal(body, &raw); err != nil {
		return healthPayload{}
	}
	return raw
}

// stillLoading reports whether an HTTP 200 response explicitly indicates the
// upstream is not ready, as Basalt does while loading weights.
func (raw healthPayload) stillLoading() bool {
	if raw.Loaded != nil && !*raw.Loaded {
		return true
	}
	if raw.Loading != nil && *raw.Loading {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(raw.Status), "loading")
}

// loadingProgress interprets the health check's fractional progress or
// Basalt's whole percent, along with any loading message.
func (raw healthPayload) loadingProgress() (LoadingProgress, bool) {
	var lp LoadingProgress
	if raw.Progress != nil {
		v := min(max(*raw.Progress, 0), 1)
		lp.Progress = &v
	} else if raw.Percent != nil {
		v := min(max(*raw.Percent/100, 0), 1)
		lp.Progress = &v
	}
	if raw.Message != nil {
		lp.Message = truncateRunes(strings.TrimSpace(*raw.Message), maxLoadingMessageLen)
	} else if raw.Loading != nil && *raw.Loading {
		lp.Message = "loading"
	}
	if lp.Progress == nil && lp.Message == "" {
		return LoadingProgress{}, false
	}
	return lp, true
}

type basaltWeightLoad struct {
	Kind    string   `json:"kind"`
	GiB     *float64 `json:"gib"`
	Percent *float64 `json:"percent"`
}

// basaltLoad reads the loaded weight size from Basalt's status API. Health
// provides the percentage but leaves out the size. Keep this lookup short so a
// slow or protected status endpoint does not hold up the health checks.
func (raw healthPayload) basaltLoad(ctx context.Context, transport http.RoundTripper, upstream *url.URL) *basaltWeightLoad {
	if string(raw.Service) != `"basalt"` || raw.Loading == nil || !*raw.Loading {
		return nil
	}
	var model string
	if err := json.Unmarshal(raw.Model, &model); err != nil || model == "" {
		return nil
	}

	ctx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, upstream.JoinPath("v1/status").String(), nil)
	if err != nil {
		return nil
	}
	resp, err := transport.RoundTrip(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxProgressBodyLen+1))
	if err != nil || len(body) > maxProgressBodyLen {
		return nil
	}

	var status struct {
		Service string           `json:"service"`
		Model   string           `json:"model"`
		Loading bool             `json:"loading"`
		Load    basaltWeightLoad `json:"load"`
	}
	if err := json.Unmarshal(body, &status); err != nil {
		return nil
	}
	if status.Service != "basalt" || status.Model != model || !status.Loading ||
		status.Load.Kind != "weights" || status.Load.GiB == nil || *status.Load.GiB < 0 {
		return nil
	}
	return &status.Load
}

func truncateRunes(s string, n int) string {
	i := 0
	for pos := range s {
		if i == n {
			return s[:pos]
		}
		i++
	}
	return s
}

// setLoading records lp on the current status and announces it. It is called
// from doStart's goroutine while run() owns state, so it only applies while
// the process is still starting: a compare-and-swap that loses to setState
// re-reads the new status and gives up once the start has moved on.
func (p *ProcessCommand) setLoading(lp LoadingProgress) {
	for {
		cur := p.status.Load()
		if cur.State != StateStarting {
			return
		}
		next := *cur
		next.Loading = &lp
		if p.status.CompareAndSwap(cur, &next) {
			break
		}
	}
	event.Emit(swaputil.ProcessLoadingEvent{
		ProcessName: p.id,
		Progress:    lp.Progress,
		Message:     lp.Message,
	})
}
