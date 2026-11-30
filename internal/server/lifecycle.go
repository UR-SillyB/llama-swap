package server

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/process"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

// LifecycleHooks connects server HTTP lifecycle endpoints (/api/server/reload,
// /api/server/shutdown) to the host process's reload and shutdown handlers.
type LifecycleHooks struct {
	OnReload   func() error
	OnShutdown func()
}

// SetLifecycleHooks installs callbacks for runtime config reload and graceful
// server shutdown.
func (s *Server) SetLifecycleHooks(hooks LifecycleHooks) {
	s.lifecycleMu.Lock()
	defer s.lifecycleMu.Unlock()
	s.lifecycle = hooks
}

// BeginShutdown marks the server as draining so health/readiness probes return
// 503 before httpServer.Shutdown begins draining in-flight requests.
func (s *Server) BeginShutdown() {
	s.draining.Store(true)
}

// IsDraining reports whether the server is shutting down or draining.
func (s *Server) IsDraining() bool {
	return s.draining.Load() || s.shuttingDown.Load()
}

func (s *Server) handleHealthProbe(w http.ResponseWriter, r *http.Request) {
	if s.IsDraining() {
		w.WriteHeader(http.StatusServiceUnavailable)
		w.Write([]byte("shutting down"))
		return
	}
	w.WriteHeader(http.StatusOK)
	w.Write([]byte("OK"))
}

func (s *Server) handleReadyProbe(w http.ResponseWriter, r *http.Request) {
	if s.IsDraining() {
		w.WriteHeader(http.StatusServiceUnavailable)
		w.Write([]byte("shutting down"))
		return
	}
	w.WriteHeader(http.StatusOK)
	w.Write([]byte("ready"))
}

type serverStatusResponse struct {
	Status           string `json:"status"`
	PID              int    `json:"pid"`
	Version          string `json:"version"`
	UptimeMs         int64  `json:"uptime_ms"`
	Draining         bool   `json:"draining"`
	Paused           bool   `json:"paused"`
	RunningModels    int    `json:"running_models"`
	InflightRequests int    `json:"inflight_requests"`
}

func (s *Server) handleAPIServerStatus(w http.ResponseWriter, r *http.Request) {
	draining := s.IsDraining()
	status := "ready"
	if draining {
		status = "draining"
	} else if s.pause != nil && s.pause.Paused() {
		status = "paused"
	}
	resp := serverStatusResponse{
		Status:           status,
		PID:              os.Getpid(),
		Version:          s.build.Version,
		UptimeMs:         time.Since(s.startedAt).Milliseconds(),
		Draining:         draining,
		Paused:           s.pause != nil && s.pause.Paused(),
		RunningModels:    len(s.local.RunningModels()),
		InflightRequests: len(s.inflight.Current().Requests),
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(resp)
}

func (s *Server) handleAPIServerReload(w http.ResponseWriter, r *http.Request) {
	s.lifecycleMu.RLock()
	onReload := s.lifecycle.OnReload
	s.lifecycleMu.RUnlock()
	if onReload == nil {
		swaputil.SendResponse(w, r, http.StatusNotImplemented, "reload hook not configured")
		return
	}
	if err := onReload(); err != nil {
		swaputil.SendResponse(w, r, http.StatusInternalServerError, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "reloaded"})
}

func (s *Server) handleAPIServerShutdown(w http.ResponseWriter, r *http.Request) {
	s.lifecycleMu.RLock()
	onShutdown := s.lifecycle.OnShutdown
	s.lifecycleMu.RUnlock()
	if onShutdown == nil {
		swaputil.SendResponse(w, r, http.StatusNotImplemented, "shutdown hook not configured")
		return
	}
	s.BeginShutdown()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusAccepted)
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "shutting_down"})
	go onShutdown()
}

func (s *Server) handleAPICleanOrphans(w http.ResponseWriter, r *http.Request) {
	dryRun := strings.EqualFold(r.URL.Query().Get("dry_run"), "1") ||
		strings.EqualFold(r.URL.Query().Get("dry_run"), "true")
	var body struct {
		DryRun *bool `json:"dry_run"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.DryRun != nil {
		dryRun = *body.DryRun
	}

	activePIDs := make(map[int]bool)
	if s.local != nil {
		for _, st := range s.local.RunningStatus() {
			if st.PID > 0 {
				activePIDs[st.PID] = true
			}
		}
	}

	orphans, err := process.CleanupOrphanProcesses(r.Context(), s.cfg.Models, activePIDs, dryRun)
	if err != nil {
		swaputil.SendResponse(w, r, http.StatusInternalServerError, err.Error())
		return
	}
	killedCount := 0
	for _, o := range orphans {
		if o.Killed {
			killedCount++
		}
	}
	if !dryRun && killedCount > 0 {
		s.recordOpsEvent("orphan_cleanup", "", "cleaned orphaned upstream processes", "warn")
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"dry_run": dryRun,
		"matched": len(orphans),
		"killed":  killedCount,
		"orphans": orphans,
	})
}
