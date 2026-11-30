package server

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/mostlygeek/llama-swap/internal/hw"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

type apiBenchmarkState struct {
	Completed bool                 `json:"completed"`
	Running   bool                 `json:"running"`
	Result    *hw.MachineBenchmark `json:"result,omitempty"`
}

func (s *Server) handleAPIHardwareRefresh(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()

	ver := s.build.Version
	if ver == "" {
		ver = "0"
	}
	snap, err := hw.Detect(ctx, ver)
	if err != nil {
		swaputil.SendResponse(w, r, http.StatusServiceUnavailable, err.Error())
		return
	}

	s.hwMu.Lock()
	s.hardware = &snap
	s.hwMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(&snap); err != nil {
		s.logs.ProxyLogs.Warnf("failed to encode hardware snapshot: %v", err)
	}
}

func (s *Server) handleAPIBenchmarkGet(w http.ResponseWriter, r *http.Request) {
	s.hwMu.RLock()
	res := s.lastBenchmark
	running := s.benchRunning
	s.hwMu.RUnlock()

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(apiBenchmarkState{
		Completed: res != nil,
		Running:   running,
		Result:    res,
	})
}

func (s *Server) handleAPIBenchmarkRun(w http.ResponseWriter, r *http.Request) {
	s.benchMu.Lock()
	defer s.benchMu.Unlock()

	s.hwMu.Lock()
	s.benchRunning = true
	snap := s.hardware
	s.hwMu.Unlock()
	defer func() {
		s.hwMu.Lock()
		s.benchRunning = false
		s.hwMu.Unlock()
	}()

	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()

	res, err := hw.RunBenchmark(ctx, hw.BenchmarkOptions{
		DetectorVersion: s.build.Version,
		Snapshot:        snap,
	})
	if err != nil {
		swaputil.SendResponse(w, r, http.StatusInternalServerError, err.Error())
		return
	}

	s.hwMu.Lock()
	s.lastBenchmark = &res
	if s.hardware == nil {
		hwCopy := res.Hardware
		s.hardware = &hwCopy
	}
	s.hwMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(apiBenchmarkState{
		Completed: true,
		Running:   false,
		Result:    &res,
	})
}

func (s *Server) handleAPIDoctor(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()

	var checkPath string
	if s.cfg.Store != nil && s.cfg.Store.Path != "" {
		checkPath = s.cfg.Store.Path
	}
	report := hw.RunDoctor(ctx, hw.DoctorOptions{
		CheckPath: checkPath,
	})
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(report)
}
