package server

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestServer_PortalCompression(t *testing.T) {
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))

	t.Run("serves gzip when the client accepts it", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)

		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", w.Code)
		}
		if got := w.Header().Get("Content-Encoding"); got != "gzip" {
			t.Fatalf("Content-Encoding = %q, want gzip", got)
		}
		if vary := strings.Join(w.Header().Values("Vary"), ","); !strings.Contains(vary, "Accept-Encoding") {
			t.Errorf("Vary = %q, want it to name Accept-Encoding", vary)
		}

		reader, err := gzip.NewReader(bytes.NewReader(w.Body.Bytes()))
		if err != nil {
			t.Fatalf("gzip reader: %v", err)
		}
		defer reader.Close()
		body, err := io.ReadAll(reader)
		if err != nil {
			t.Fatalf("read decompressed body: %v", err)
		}
		if !strings.Contains(string(body), "./upstream/image-gateway/") {
			t.Error("decompressed portal is missing its entry links")
		}
		if len(w.Body.Bytes()) >= len(body) {
			t.Errorf("compressed body (%d bytes) is not smaller than identity (%d bytes)", len(w.Body.Bytes()), len(body))
		}
	})

	t.Run("serves identity without Accept-Encoding", func(t *testing.T) {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))

		if got := w.Header().Get("Content-Encoding"); got != "" {
			t.Errorf("Content-Encoding = %q, want none", got)
		}
		if !strings.Contains(w.Body.String(), "./ui/") {
			t.Error("identity portal is missing its console link")
		}
	})
}
