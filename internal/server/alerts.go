package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/mostlygeek/llama-swap/internal/config"
	"github.com/mostlygeek/llama-swap/internal/perf"
	"github.com/mostlygeek/llama-swap/internal/store"
)

type AlertStatus struct {
	Name        string   `json:"name"`
	Metric      string   `json:"metric"`
	Op          string   `json:"op"`
	Threshold   float64  `json:"threshold"`
	ForSeconds  int      `json:"for_seconds"`
	Severity    string   `json:"severity"`
	Active      bool     `json:"active"`
	Value       *float64 `json:"value,omitempty"`
	FiringSince string   `json:"firing_since,omitempty"`
	Message     string   `json:"message"`
}

type alertRuleTracker struct {
	rule         config.AlertRuleConfig
	pendingSince time.Time
	firingSince  time.Time
	active       bool
	lastValue    *float64
	message      string
}

type AlertEngine struct {
	rules      []config.AlertRuleConfig
	webhookURL string

	mu          sync.RWMutex
	trackers    map[string]*alertRuleTracker
	latestErr5m float64
}

func newAlertEngine(cfg config.AlertsConfig) *AlertEngine {
	trackers := make(map[string]*alertRuleTracker, len(cfg.Rules))
	for _, r := range cfg.Rules {
		trackers[r.Name] = &alertRuleTracker{rule: r}
	}
	return &AlertEngine{
		rules:      append([]config.AlertRuleConfig(nil), cfg.Rules...),
		webhookURL: cfg.WebhookURL,
		trackers:   trackers,
	}
}

func (e *AlertEngine) Evaluate(now time.Time, metricValues map[string]float64, errRate5m float64, onTransition func(st AlertStatus, firing bool)) {
	if e == nil {
		return
	}
	e.mu.Lock()
	e.latestErr5m = errRate5m
	var transitions []struct {
		status AlertStatus
		firing bool
	}

	for _, rule := range e.rules {
		tr := e.trackers[rule.Name]
		if tr == nil {
			tr = &alertRuleTracker{rule: rule}
			e.trackers[rule.Name] = tr
		}
		val, ok := metricValues[rule.Metric]
		if !ok {
			if tr.active {
				tr.active = false
				tr.pendingSince = time.Time{}
				tr.firingSince = time.Time{}
				tr.lastValue = nil
				tr.message = rule.Metric + " metric unavailable"
				transitions = append(transitions, struct {
					status AlertStatus
					firing bool
				}{status: trackerToStatus(tr), firing: false})
			} else {
				tr.pendingSince = time.Time{}
			}
			continue
		}

		vCopy := val
		tr.lastValue = &vCopy
		breached := evalRuleCondition(val, rule.Op, rule.Value)
		if !breached {
			tr.pendingSince = time.Time{}
			if tr.active {
				tr.active = false
				tr.firingSince = time.Time{}
				tr.message = fmt.Sprintf("%s recovered (%.2f %s %.2f)", rule.Metric, val, rule.Op, rule.Value)
				transitions = append(transitions, struct {
					status AlertStatus
					firing bool
				}{status: trackerToStatus(tr), firing: false})
			} else {
				tr.message = "ok"
			}
			continue
		}

		if tr.pendingSince.IsZero() {
			tr.pendingSince = now
		}
		hold := time.Duration(rule.ForSeconds) * time.Second
		if !tr.active && now.Sub(tr.pendingSince) >= hold {
			tr.active = true
			tr.firingSince = now
			tr.message = fmt.Sprintf("%s: %s %.2f %s %.2f", rule.Name, rule.Metric, val, rule.Op, rule.Value)
			transitions = append(transitions, struct {
				status AlertStatus
				firing bool
			}{status: trackerToStatus(tr), firing: true})
		} else if tr.active {
			tr.message = fmt.Sprintf("%s: %s %.2f %s %.2f", rule.Name, rule.Metric, val, rule.Op, rule.Value)
		} else {
			tr.message = fmt.Sprintf("pending (%.2f %s %.2f)", val, rule.Op, rule.Value)
		}
	}
	e.mu.Unlock()

	if onTransition != nil {
		for _, t := range transitions {
			onTransition(t.status, t.firing)
		}
	}
}

func (e *AlertEngine) Statuses() (statuses []AlertStatus, errRate5m float64) {
	if e == nil {
		return []AlertStatus{}, 0
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	statuses = make([]AlertStatus, 0, len(e.rules))
	for _, r := range e.rules {
		if tr := e.trackers[r.Name]; tr != nil {
			statuses = append(statuses, trackerToStatus(tr))
		}
	}
	return statuses, e.latestErr5m
}

func trackerToStatus(tr *alertRuleTracker) AlertStatus {
	sev := "warn"
	if tr.active {
		sev = "error"
	}
	st := AlertStatus{
		Name:       tr.rule.Name,
		Metric:     tr.rule.Metric,
		Op:         tr.rule.Op,
		Threshold:  tr.rule.Value,
		ForSeconds: tr.rule.ForSeconds,
		Severity:   sev,
		Active:     tr.active,
		Value:      tr.lastValue,
		Message:    tr.message,
	}
	if tr.active && !tr.firingSince.IsZero() {
		st.FiringSince = tr.firingSince.UTC().Format(time.RFC3339)
	}
	return st
}

func evalRuleCondition(val float64, op string, threshold float64) bool {
	switch op {
	case ">":
		return val > threshold
	case ">=":
		return val >= threshold
	case "<":
		return val < threshold
	case "<=":
		return val <= threshold
	case "==":
		return val == threshold
	default:
		return false
	}
}

func (s *Server) startAlertEngine() {
	if len(s.cfg.Alerts.Rules) == 0 && s.store == nil {
		return
	}
	s.bgWG.Add(1)
	go func() {
		defer s.bgWG.Done()
		ticker := time.NewTicker(10 * time.Second)
		defer ticker.Stop()

		for {
			select {
			case <-s.shutdownCtx.Done():
				return
			case <-ticker.C:
				s.evaluateAlertsOnce()
			}
		}
	}()
}

func (s *Server) evaluateAlertsOnce() {
	ctx, cancel := context.WithTimeout(s.shutdownCtx, 3*time.Second)
	defer cancel()

	metricVals := make(map[string]float64)
	if s.perfAvailable() {
		if metrics, err := s.perf.Snapshot(ctx); err == nil {
			metricVals = summarizeMetricsForAlerts(metrics)
		}
	}
	errRate5m := s.compute5mErrorRate(ctx)
	metricVals["req.err_rate_5m"] = errRate5m

	if s.alertEngine == nil {
		return
	}
	s.alertEngine.Evaluate(time.Now().UTC(), metricVals, errRate5m, func(st AlertStatus, firing bool) {
		sev := st.Severity
		if !firing {
			sev = "info"
		}
		s.recordOpsEvent("alert", st.Name, st.Message, sev)
		if s.cfg.Alerts.WebhookURL != "" {
			go postAlertWebhook(s.cfg.Alerts.WebhookURL, st)
		}
	})
}

func (s *Server) compute5mErrorRate(ctx context.Context) float64 {
	if s.store == nil {
		return 0
	}
	now := time.Now().UTC()
	stats, err := s.store.Activity().Stats(ctx, store.ActivityStatsQuery{
		ActivityFilter: store.ActivityFilter{
			Start: now.Add(-5 * time.Minute),
			End:   now,
		},
	})
	if err != nil || stats.TotalRequests <= 0 {
		return 0
	}
	return float64(stats.ErrorRequests) / float64(stats.TotalRequests) * 100.0
}

func summarizeMetricsForAlerts(metrics []perf.Metric) map[string]float64 {
	vals := make(map[string]float64)
	var cpuSum float64
	var cpuCnt int
	var gpuMemUsed, gpuMemTotal float64
	var memTotal, memUsed, commitUsed, commitLimit float64

	for _, m := range metrics {
		name := m.Name()
		v := m.Value()
		switch name {
		case perf.MetricCPUUtil:
			cpuSum += v
			cpuCnt++
		case perf.MetricGPUTemp, perf.MetricGPUMemTemp, perf.MetricGPUUtil, perf.MetricGPUPower,
			perf.MetricSystemTemp, perf.MetricGPUThrottle, perf.MetricDiskUtil:
			if cur, ok := vals[name]; !ok || v > cur {
				vals[name] = v
			}
		case perf.MetricGPUMemUsed:
			if v > gpuMemUsed {
				gpuMemUsed = v
			}
		case perf.MetricGPUMemTotal:
			if v > gpuMemTotal {
				gpuMemTotal = v
			}
		case perf.MetricMemTotal:
			memTotal = v
		case perf.MetricMemUsed:
			memUsed = v
		case perf.MetricMemCommitUsed:
			commitUsed = v
		case perf.MetricMemCommitLimit:
			commitLimit = v
		}
	}
	if cpuCnt > 0 {
		vals["cpu.util"] = cpuSum / float64(cpuCnt)
	}
	if memTotal > 0 {
		vals["mem.util"] = (memUsed / memTotal) * 100.0
	}
	if commitLimit > 0 {
		vals["mem.commit.util"] = (commitUsed / commitLimit) * 100.0
	}
	if gpuMemTotal > 0 {
		vals["gpu.mem.util"] = (gpuMemUsed / gpuMemTotal) * 100.0
	}
	return vals
}

func postAlertWebhook(webhookURL string, st AlertStatus) {
	host, _ := os.Hostname()
	payload := map[string]any{
		"alert":     st,
		"os":        runtime.GOOS,
		"host":      host,
		"timestamp": time.Now().UTC().Format(time.RFC3339),
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err == nil {
		resp.Body.Close()
	}
}

func (s *Server) handleAPIAlerts(w http.ResponseWriter, r *http.Request) {
	statuses, errRate := s.alertEngine.Statuses()
	if errRate == 0 && s.store != nil {
		errRate = s.compute5mErrorRate(r.Context())
	}
	activeCount := 0
	for _, st := range statuses {
		if st.Active {
			activeCount++
		}
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"enabled":      len(s.cfg.Alerts.Rules) > 0,
		"os":           runtime.GOOS,
		"active_count": activeCount,
		"err_rate_5m":  errRate,
		"rules":        statuses,
	})
}
