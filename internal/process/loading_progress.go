package process

import (
	"encoding/json"
	"strings"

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

// LoadingProgress is what an upstream reported about its own startup in the
// body of a not-yet-ready health check response.
type LoadingProgress struct {
	// Progress is the fraction loaded, from 0 to 1. Nil when the upstream
	// sent only a message.
	Progress *float64
	// Message describes the current loading step. Empty when the upstream
	// sent only a progress value.
	Message string
}

func (lp *LoadingProgress) equal(o *LoadingProgress) bool {
	if lp == nil || o == nil {
		return lp == o
	}
	if lp.Message != o.Message || (lp.Progress == nil) != (o.Progress == nil) {
		return false
	}
	return lp.Progress == nil || *lp.Progress == *o.Progress
}

type healthPayload struct {
	Status   string   `json:"status"`
	Loaded   *bool    `json:"loaded"`
	Loading  *bool    `json:"loading"`
	Progress *float64 `json:"progress"`
	Percent  *float64 `json:"percent"`
	Message  *string  `json:"message"`
}

func parseHealthPayload(body []byte) (healthPayload, bool) {
	if len(body) == 0 || len(body) > maxProgressBodyLen {
		return healthPayload{}, false
	}
	var raw healthPayload
	if err := json.Unmarshal(body, &raw); err != nil {
		return healthPayload{}, false
	}
	return raw, true
}

// healthStillLoading reports whether an HTTP 200 health body explicitly
// indicates the upstream is still loading (e.g. Basalt returning HTTP 200 with
// {"loaded": false, "loading": true} before weights finish loading).
func healthStillLoading(body []byte) bool {
	raw, ok := parseHealthPayload(body)
	if !ok {
		return false
	}
	if raw.Loaded != nil && !*raw.Loaded {
		return true
	}
	if raw.Loading != nil && *raw.Loading {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(raw.Status), "loading")
}

// parseLoadingProgress reads loading progress from a health check body shaped
// like {"progress": 0.42, "message": "loading tensors"} or Basalt's
// {"loading": true, "percent": 42}. Both fields are optional, but a body with
// neither, or one that is not a JSON object, is not a progress report.
func parseLoadingProgress(body []byte) (LoadingProgress, bool) {
	raw, ok := parseHealthPayload(body)
	if !ok {
		return LoadingProgress{}, false
	}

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
