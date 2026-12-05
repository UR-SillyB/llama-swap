package process

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mostlygeek/llama-swap/internal/config"
	"github.com/mostlygeek/llama-swap/internal/event"
	"github.com/mostlygeek/llama-swap/internal/swaputil"
)

func TestProcessCommand_ParseLoadingProgress(t *testing.T) {
	f := func(v float64) *float64 { return &v }

	tests := []struct {
		name   string
		body   string
		want   LoadingProgress
		wantOK bool
	}{
		{"progress and message", `{"progress":0.25,"message":"loading tensors"}`, LoadingProgress{Progress: f(0.25), Message: "loading tensors"}, true},
		{"progress only", `{"progress":0}`, LoadingProgress{Progress: f(0)}, true},
		{"unrelated model and service metadata", `{"loading":true,"progress":0.2,"model":{"id":"example"},"service":42}`, LoadingProgress{Progress: f(0.2), Message: "loading"}, true},
		{"message only", `{"message":"  warming up  "}`, LoadingProgress{Message: "warming up"}, true},
		{"progress clamped high", `{"progress":7}`, LoadingProgress{Progress: f(1)}, true},
		{"progress clamped low", `{"progress":-1}`, LoadingProgress{Progress: f(0)}, true},
		{"kyojin loading body", `{"status":"loading","source":"kyojin","message":"loading weights, 42% (stage 2 of 4)","progress":0.42,"stage":"weights","stage_index":2,"stage_count":4,"stage_progress":0.7,"elapsed_s":12.5,"eta_s":null,"stage_eta_s":null,"progress_basis":"stages"}`, LoadingProgress{Progress: f(0.42), Message: "loading weights, 42% (stage 2 of 4)"}, true},
		{"basalt loading body", `{"status":"ok","loaded":false,"loading":true,"percent":94}`, LoadingProgress{Progress: f(0.94), Message: "loading"}, true},
		{"basalt loading without percent", `{"status":"ok","loaded":false,"loading":true,"percent":null}`, LoadingProgress{Message: "loading"}, true},
		{"llama-server loading body", `{"error":{"code":503,"message":"Loading model","type":"unavailable_error"}}`, LoadingProgress{}, false},
		{"empty message", `{"message":""}`, LoadingProgress{}, false},
		{"not json", `Service Unavailable`, LoadingProgress{}, false},
		{"empty body", ``, LoadingProgress{}, false},
		{"wrong type", `{"progress":"half"}`, LoadingProgress{}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := parseHealthPayload([]byte(tt.body)).loadingProgress()
			if ok != tt.wantOK {
				t.Fatalf("ok = %v, want %v", ok, tt.wantOK)
			}
			if !got.equal(&tt.want) {
				t.Errorf("got %+v, want %+v", got, tt.want)
			}
		})
	}
}

func TestProcessCommand_ParseLoadingProgressTrimsMessage(t *testing.T) {
	// Multi-byte characters check the cut lands on a character boundary.
	long := strings.Repeat("é", maxLoadingMessageLen+10)
	got, ok := parseHealthPayload([]byte(fmt.Sprintf(`{"message":%q}`, long))).loadingProgress()
	if !ok {
		t.Fatal("expected a progress report")
	}
	if n := len([]rune(got.Message)); n != maxLoadingMessageLen {
		t.Errorf("message is %d characters, want %d", n, maxLoadingMessageLen)
	}
	if got.Message != strings.Repeat("é", maxLoadingMessageLen) {
		t.Error("message was not cut on a character boundary")
	}
}

// progressUpstream serves a health check that answers 503 with body(n) for
// the first `reports` polls, n counting from 1, and then becomes ready.
func progressUpstream(t *testing.T, reports int64, body func(n int64) string) *httptest.Server {
	t.Helper()
	var polls atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := polls.Add(1)
		if n > reports {
			w.WriteHeader(http.StatusOK)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		fmt.Fprint(w, body(n))
	}))
	t.Cleanup(srv.Close)
	return srv
}

// TestProcessCommand_LoadingProgressExtendsTimeout checks that a load which
// keeps reporting progress is not cut off by the health check timeout, and that
// each report is published on the status and as an event.
func TestProcessCommand_LoadingProgressExtendsTimeout(t *testing.T) {
	skipIfNoSimpleResponder(t)

	// Three reports one second apart take longer than the timeout below.
	mock := progressUpstream(t, 3, func(n int64) string {
		return fmt.Sprintf(`{"progress":%g,"message":"step %d"}`, float64(n)/4, n)
	})
	cmd, _ := simpleResponderCmd(t, "-silent")
	p := newProcessCommand(t, config.ModelConfig{
		Cmd:           cmd,
		Proxy:         mock.URL,
		CheckEndpoint: "/health",
	})

	events := make(chan swaputil.ProcessLoadingEvent, 16)
	cancel := event.On(func(e swaputil.ProcessLoadingEvent) {
		if e.ProcessName == p.id {
			events <- e
		}
	})
	defer cancel()

	var sawStatus atomic.Bool
	stopWatch := make(chan struct{})
	defer close(stopWatch)
	go func() {
		for {
			select {
			case <-stopWatch:
				return
			case <-time.After(testPollInterval):
				if st := p.Status(); st.State == StateStarting && st.Loading != nil && st.Loading.Progress != nil {
					sawStatus.Store(true)
				}
			}
		}
	}()

	ctx, cancelCtx := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelCtx()
	if err := p.EnsureReady(ctx, 1500*time.Millisecond); err != nil {
		t.Fatalf("EnsureReady: %v", err)
	}
	defer p.Stop(testStopTimeout)

	if !sawStatus.Load() {
		t.Error("Status() never carried loading progress while starting")
	}
	if st := p.Status(); st.Loading != nil {
		t.Errorf("Loading = %+v after ready, want nil", st.Loading)
	}

	select {
	case e := <-events:
		if e.Progress == nil || e.Message != "step 1" {
			t.Errorf("first event = %+v, want progress and message \"step 1\"", e)
		}
	case <-time.After(time.Second):
		t.Fatal("no ProcessLoadingEvent emitted")
	}
}

// TestProcessCommand_LoadingProgressStalls checks that only a change in the
// reported progress value holds the start open past the health check timeout.
func TestProcessCommand_LoadingProgressStalls(t *testing.T) {
	skipIfNoSimpleResponder(t)

	tests := []struct {
		name    string
		body    func(n int64) string
		wantErr string
	}{
		{
			name:    "same report",
			body:    func(int64) string { return `{"progress":0.1,"message":"step 1"}` },
			wantErr: "without loading progress",
		},
		{
			// kyojin's message carries an ETA that keeps changing, and grows,
			// while a stage is stuck.
			name:    "message changes but progress does not",
			body:    func(n int64) string { return fmt.Sprintf(`{"progress":0.1,"message":"about %d s left"}`, 10+n) },
			wantErr: "without loading progress",
		},
		{
			name:    "message without progress",
			body:    func(n int64) string { return fmt.Sprintf(`{"message":"step %d"}`, n) },
			wantErr: "health check timed out after 1.5s",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mock := progressUpstream(t, 1000, tt.body)
			cmd, _ := simpleResponderCmd(t, "-silent")
			p := newProcessCommand(t, config.ModelConfig{
				Cmd:           cmd,
				Proxy:         mock.URL,
				CheckEndpoint: "/health",
			})

			// The upstream never becomes ready, so if the health check timeout
			// did not fire, EnsureReady would end with this context's deadline
			// error instead. The wait is not timed: after the timeout the
			// process is torn down, which on Windows takes the full 5s graceful
			// stop because simple-responder ignores a taskkill without /f.
			ctx, cancelCtx := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancelCtx()
			err := p.EnsureReady(ctx, 1500*time.Millisecond)
			if err == nil || !strings.HasSuffix(err.Error(), tt.wantErr) {
				t.Fatalf("EnsureReady error = %v, want one ending in %q", err, tt.wantErr)
			}
		})
	}
}

func TestProcessCommand_HealthStillLoadingOn200(t *testing.T) {
	tests := []struct {
		name string
		body string
		want bool
	}{
		{"empty body", "", false},
		{"plain ok", `{"status":"ok"}`, false},
		{"basalt loaded", `{"status":"ok","loaded":true,"loading":false,"percent":null}`, false},
		{"basalt loading", `{"status":"ok","loaded":false,"loading":true,"percent":42}`, true},
		{"loaded false without loading flag", `{"status":"ok","loaded":false,"loading":false,"percent":null}`, true},
		{"loading true only", `{"loading":true}`, true},
		{"status loading", `{"status":"loading"}`, true},
		{"html body", `<html>ok</html>`, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := parseHealthPayload([]byte(tt.body)).stillLoading(); got != tt.want {
				t.Errorf("healthStillLoading(%s) = %v, want %v", tt.body, got, tt.want)
			}
		})
	}
}

// TestProcessCommand_HTTP200LoadingStaysStarting checks that an upstream like
// Basalt returning HTTP 200 with loaded=false/loading=true does not pass the
// health check prematurely, reports percent progress, and becomes ready once
// loaded=true.
func TestProcessCommand_HTTP200LoadingStaysStarting(t *testing.T) {
	skipIfNoSimpleResponder(t)

	var polls atomic.Int64
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/health":
			n := polls.Add(1)
			if n <= 3 {
				fmt.Fprintf(w, `{"service":"basalt","model":"test-model","status":"ok","loaded":false,"loading":true,"percent":%d}`, n*30)
				return
			}
			fmt.Fprint(w, `{"service":"basalt","model":"test-model","status":"ok","loaded":true,"loading":false}`)
		case "/v1/status":
			n := polls.Load()
			if n == 1 {
				// An inaccessible status API must not suppress health progress.
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			fmt.Fprintf(w, `{"service":"basalt","model":"test-model","loading":true,"load":{"kind":"weights","percent":%d,"gib":%.1f}}`, n*30, float64(n)*12.5)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(mock.Close)

	cmd, _ := simpleResponderCmd(t, "-silent")
	p := newProcessCommand(t, config.ModelConfig{
		Cmd:           cmd,
		Proxy:         mock.URL,
		CheckEndpoint: "/health",
	})

	events := make(chan swaputil.ProcessLoadingEvent, 16)
	cancel := event.On(func(e swaputil.ProcessLoadingEvent) {
		if e.ProcessName == p.id {
			events <- e
		}
	})
	defer cancel()

	var sawProgress atomic.Bool
	var sawWeightSize atomic.Bool
	stopWatch := make(chan struct{})
	defer close(stopWatch)
	go func() {
		for {
			select {
			case <-stopWatch:
				return
			case <-time.After(testPollInterval):
				if st := p.Status(); st.State == StateStarting && st.Loading != nil && st.Loading.Progress != nil {
					sawProgress.Store(true)
					if st.Loading.LoadedGiB != nil && *st.Loading.LoadedGiB == 25 && *st.Loading.Progress == 0.6 {
						sawWeightSize.Store(true)
					}
				}
			}
		}
	}()

	ctx, cancelCtx := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelCtx()
	if err := p.EnsureReady(ctx, 1500*time.Millisecond); err != nil {
		t.Fatalf("EnsureReady: %v", err)
	}
	defer p.Stop(testStopTimeout)

	if polls.Load() < 4 {
		t.Fatalf("polls = %d, want >= 4 (passed prematurely while loaded=false)", polls.Load())
	}
	if !sawProgress.Load() {
		t.Error("Status() never carried loading progress while waiting on HTTP 200 loading")
	}
	if !sawWeightSize.Load() {
		t.Error("Status() never carried the 25 GiB loaded at 60% from Basalt's status API")
	}
	if st := p.Status(); st.Loading != nil {
		t.Errorf("Loading = %+v after ready, want nil", st.Loading)
	}

	select {
	case e := <-events:
		if e.Progress == nil || *e.Progress != 0.3 {
			t.Errorf("first event = %+v, want progress=0.3", e)
		}
	case <-time.After(time.Second):
		t.Fatal("no ProcessLoadingEvent emitted")
	}
}
