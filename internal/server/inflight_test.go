package server

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mostlygeek/llama-swap/internal/config"
)

// TestInflight_CancelUnblocksStalledClientWrite replicates the stuck-request
// bug: a streaming handler blocked in Write because the client stopped
// reading. Context cancellation cannot wake a write already in progress, so
// without the abort hook the tracker entry would outlive the cancel call.
func TestInflight_CancelUnblocksStalledClientWrite(t *testing.T) {
	tracker := newInflightTracker()
	handlerDone := make(chan error, 1)
	var writes atomic.Int64

	mw := CreateInflightMiddleware(tracker, config.Config{})(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		chunk := make([]byte, 256*1024)
		for {
			if _, err := w.Write(chunk); err != nil {
				handlerDone <- err
				return
			}
			writes.Add(1)
			time.Sleep(time.Millisecond)
		}
	}))
	srv := httptest.NewServer(mw)
	defer srv.Close()

	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	if _, err := fmt.Fprint(conn, "POST /v1/chat/completions HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n"); err != nil {
		t.Fatalf("send request: %v", err)
	}

	// Kernel buffers absorb the first writes; once they fill, every Write
	// blocks while the client reads nothing. Two consecutive polls with the
	// same counter mean the handler is stuck inside Write.
	var last int64 = -1
	for i := 0; i < 10; i++ {
		time.Sleep(300 * time.Millisecond)
		n := writes.Load()
		if n == last {
			break
		}
		last = n
	}

	snapshot := tracker.Current()
	if len(snapshot.Requests) != 1 {
		t.Fatalf("inflight requests = %d, want 1", len(snapshot.Requests))
	}
	id := snapshot.Requests[0].ID

	if !tracker.Cancel(id) {
		t.Fatalf("Cancel(%q) = false, want true", id)
	}

	select {
	case err := <-handlerDone:
		t.Logf("handler unwound with: %v", err)
	case <-time.After(5 * time.Second):
		t.Fatal("handler still blocked on client write 5s after cancel")
	}
	waitInflightTrackerCount(t, tracker, 0)
}

// TestInflight_CancelActiveStream checks that cancelling a healthy stream
// still unwinds the handler through request-context cancellation.
func TestInflight_CancelActiveStream(t *testing.T) {
	tracker := newInflightTracker()
	handlerDone := make(chan error, 1)

	mw := CreateInflightMiddleware(tracker, config.Config{})(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		chunk := make([]byte, 1024)
		for {
			select {
			case <-r.Context().Done():
				handlerDone <- nil
				return
			default:
			}
			if _, err := w.Write(chunk); err != nil {
				handlerDone <- err
				return
			}
			time.Sleep(5 * time.Millisecond)
		}
	}))
	srv := httptest.NewServer(mw)
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/v1/chat/completions")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	defer resp.Body.Close()

	// Let the stream run so the cancel lands on an active request.
	buf := make([]byte, 4096)
	if _, err := io.ReadFull(resp.Body, buf); err != nil {
		t.Fatalf("read stream: %v", err)
	}

	var id string
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if snap := tracker.Current(); len(snap.Requests) == 1 {
			id = snap.Requests[0].ID
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if id == "" {
		t.Fatal("timed out waiting for inflight entry")
	}

	if !tracker.Cancel(id) {
		t.Fatalf("Cancel(%q) = false, want true", id)
	}
	select {
	case err := <-handlerDone:
		if err != nil {
			t.Logf("handler unwound with: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("handler still running 5s after cancel")
	}
	waitInflightTrackerCount(t, tracker, 0)
}
