package server

import (
	"context"
	"encoding/json"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/event"
	"github.com/mostlygeek/llama-swap/internal/process"
	"github.com/mostlygeek/llama-swap/internal/store"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

func (s *Server) recordOpsEvent(eventType, model, detail, severity string) {
	if s.shuttingDown.Load() {
		return
	}
	if strings.TrimSpace(severity) == "" {
		severity = "info"
	}
	ev := store.OpsEvent{
		Timestamp: time.Now().UTC(),
		OS:        runtime.GOOS,
		EventType: eventType,
		Model:     model,
		Detail:    detail,
		Severity:  severity,
	}
	if s.store != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		if saved, err := s.store.OpsEvents().Insert(ctx, ev); err == nil {
			ev = saved
		}
		cancel()
	}
	event.Emit(swaputil.OpsEventNotice{
		ID:        ev.ID,
		Timestamp: ev.Timestamp,
		OS:        ev.OS,
		EventType: ev.EventType,
		Model:     ev.Model,
		Detail:    ev.Detail,
		Severity:  ev.Severity,
	})
}

func (s *Server) startOpsEventRecorder() context.CancelFunc {
	cancels := []context.CancelFunc{
		event.On(func(e swaputil.ProcessStateChangeEvent) {
			switch {
			case e.NewState == string(process.StateReady):
				s.recordOpsEvent("load_ready", e.ProcessName, "model became ready", "info")
			case e.OldState == string(process.StateReady) && e.NewState == string(process.StateStopping):
				s.recordOpsEvent("unload", e.ProcessName, "unloading model", "info")
			case e.OldState == string(process.StateReady) && e.NewState == string(process.StateStopped):
				s.recordOpsEvent("unload", e.ProcessName, "model stopped", "info")
			}
		}),
		event.On(func(e swaputil.ProcessCrashEvent) {
			evType := "crash"
			sev := "warn"
			detail := e.Detail
			if e.BreakerOpen {
				evType = "breaker"
				sev = "error"
				detail = detail + " (circuit breaker tripped until " + e.BreakerUntil.Format(time.RFC3339) + ")"
			}
			s.recordOpsEvent(evType, e.ProcessName, detail, sev)
		}),
		event.On(func(e swaputil.ConfigFileChangedEvent) {
			if e.State == swaputil.ReloadingStateEnd {
				s.recordOpsEvent("reload", "", "configuration reloaded", "info")
			}
		}),
	}
	return func() {
		for _, c := range cancels {
			if c != nil {
				c()
			}
		}
	}
}

func (s *Server) handleAPIEventsHistory(w http.ResponseWriter, r *http.Request) {
	if s.store == nil {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"events": []store.OpsEvent{}})
		return
	}
	q := r.URL.Query()
	limit := 100
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 1000 {
			limit = n
		}
	}
	events, err := s.store.OpsEvents().List(r.Context(), store.OpsEventQuery{
		EventType: q.Get("type"),
		Model:     q.Get("model"),
		Severity:  q.Get("severity"),
		Limit:     limit,
	})
	if err != nil {
		swaputil.SendResponse(w, r, http.StatusInternalServerError, "failed to load events history")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"events": events})
}
