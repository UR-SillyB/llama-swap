package server

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mostlygeek/llama-swap/internal/config"
)

// newWebDirFixture builds a webDir tree: index.html, a hashed asset with
// pre-compressed siblings, a secret file that must never be reachable, and
// root-level favicon/manifest files.
func newWebDirFixture(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	write := func(name, content string) {
		t.Helper()
		full := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("index.html", "<html><body>standalone SPA</body></html>")
	write("assets/app.js", "console.log('app')")
	write("assets/app.js.br", "precompressed-brotli")
	write("assets/app.js.gz", "precompressed-gzip")
	write("assets/style.css", "body{}")
	write("favicon.svg", "<svg></svg>")
	write("site.webmanifest", "{}")
	write("secret.txt", "must not be served")
	return dir
}

// newTestServerWithWebDir is newTestServer with webDir set and the mux built.
func newTestServerWithWebDir(t *testing.T, dir string) *Server {
	t.Helper()
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
	s.webDir = dir
	s.routes()
	return s
}

func TestServer_WebDir(t *testing.T) {
	dir := newWebDirFixture(t)

	t.Run("serves index.html at root with no-cache", func(t *testing.T) {
		s := newTestServerWithWebDir(t, dir)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", w.Code)
		}
		if ct := w.Header().Get("Content-Type"); !strings.Contains(ct, "text/html") {
			t.Errorf("Content-Type = %q, want text/html", ct)
		}
		if cc := w.Header().Get("Cache-Control"); cc != "no-cache" {
			t.Errorf("Cache-Control = %q, want no-cache", cc)
		}
		if !strings.Contains(w.Body.String(), "standalone SPA") {
			t.Errorf("body = %q, want the webDir index.html", w.Body.String())
		}
	})

	t.Run("serves SPA routes from index.html", func(t *testing.T) {
		s := newTestServerWithWebDir(t, dir)
		for _, path := range []string{
			"/chat", "/chat/", "/chat/session/42",
			"/studio", "/studio/", "/studio/models",
			"/docs", "/docs/guide/intro",
			"/ops", "/ops/models",
		} {
			w := httptest.NewRecorder()
			s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
			if w.Code != http.StatusOK {
				t.Errorf("%s: status = %d, want 200", path, w.Code)
				continue
			}
			if !strings.Contains(w.Body.String(), "standalone SPA") {
				t.Errorf("%s: body = %q, want index.html fallback", path, w.Body.String())
			}
		}
	})

	t.Run("serves assets with immutable cache", func(t *testing.T) {
		s := newTestServerWithWebDir(t, dir)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/assets/app.js", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", w.Code)
		}
		if cc := w.Header().Get("Cache-Control"); cc != assetsCacheControl {
			t.Errorf("Cache-Control = %q, want %q", cc, assetsCacheControl)
		}
		if body := w.Body.String(); body != "console.log('app')" {
			t.Errorf("body = %q, want the identity asset", body)
		}
	})

	t.Run("serves precompressed assets when accepted", func(t *testing.T) {
		s := newTestServerWithWebDir(t, dir)
		for _, tc := range []struct {
			accept string
			want   string
			body   string
		}{
			{"br", "br", "precompressed-brotli"},
			{"gzip", "gzip", "precompressed-gzip"},
			{"gzip, deflate, br", "br", "precompressed-brotli"},
		} {
			req := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
			req.Header.Set("Accept-Encoding", tc.accept)
			w := httptest.NewRecorder()
			s.ServeHTTP(w, req)

			if w.Code != http.StatusOK {
				t.Errorf("%s: status = %d, want 200", tc.accept, w.Code)
				continue
			}
			if got := w.Header().Get("Content-Encoding"); got != tc.want {
				t.Errorf("%s: Content-Encoding = %q, want %q", tc.accept, got, tc.want)
			}
			if body := w.Body.String(); body != tc.body {
				t.Errorf("%s: body = %q, want %q", tc.accept, body, tc.body)
			}
		}

		t.Run("identity when no encoding is accepted", func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/assets/style.css", nil)
			w := httptest.NewRecorder()
			s.ServeHTTP(w, req)
			if w.Code != http.StatusOK || w.Header().Get("Content-Encoding") != "" {
				t.Errorf("status = %d, Content-Encoding = %q, want 200 and identity", w.Code, w.Header().Get("Content-Encoding"))
			}
		})
	})

	t.Run("rejects path traversal", func(t *testing.T) {
		s := newTestServerWithWebDir(t, dir)

		t.Run("via encoded dot-dot segments", func(t *testing.T) {
			w := httptest.NewRecorder()
			s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/assets/%2e%2e/secret.txt", nil))
			if w.Code == http.StatusOK {
				t.Errorf("status = 200; traversal must not serve %q", w.Body.String())
			}
			if strings.Contains(w.Body.String(), "must not be served") {
				t.Error("traversal leaked the secret file")
			}
		})

		t.Run("via raw dot-dot path in the handler", func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
			req.URL.Path = "/assets/../../secret.txt"
			w := httptest.NewRecorder()
			s.handleWebDirAsset(w, req)
			if w.Code != http.StatusNotFound {
				t.Errorf("status = %d, want 404", w.Code)
			}
			if strings.Contains(w.Body.String(), "must not be served") {
				t.Error("traversal leaked the secret file")
			}
		})

		t.Run("unknown asset is 404", func(t *testing.T) {
			w := httptest.NewRecorder()
			s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/assets/missing.js", nil))
			if w.Code != http.StatusNotFound {
				t.Errorf("status = %d, want 404", w.Code)
			}
		})
	})

	t.Run("serves root favicon and manifest from webDir", func(t *testing.T) {
		s := newTestServerWithWebDir(t, dir)
		for path, want := range map[string]string{
			"/favicon.svg":      "<svg></svg>",
			"/site.webmanifest": "{}",
		} {
			w := httptest.NewRecorder()
			s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
			if w.Code != http.StatusOK {
				t.Errorf("%s: status = %d, want 200", path, w.Code)
				continue
			}
			if w.Body.String() != want {
				t.Errorf("%s: body = %q, want %q", path, w.Body.String(), want)
			}
		}
	})

	t.Run("respects api key auth on root and SPA routes", func(t *testing.T) {
		cfg := config.Config{RequiredAPIKeys: []string{"secret-key"}}
		s := newTestServerWithConfig(cfg, newStubRouter(nil, ""), newStubRouter(nil, ""))
		s.webDir = dir
		s.routes()

		for _, path := range []string{"/", "/chat", "/studio", "/ops/models"} {
			w := httptest.NewRecorder()
			s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
			if w.Code != http.StatusUnauthorized {
				t.Errorf("%s: unauthenticated status = %d, want 401", path, w.Code)
			}

			req := httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Authorization", "Bearer secret-key")
			w2 := httptest.NewRecorder()
			s.ServeHTTP(w2, req)
			if w2.Code != http.StatusOK {
				t.Errorf("%s: authenticated status = %d, want 200", path, w2.Code)
			}
		}
	})

	t.Run("does not interfere with existing routes", func(t *testing.T) {
		s := newTestServerWithWebDir(t, dir)

		checks := []struct {
			path string
			want int
		}{
			{"/health", http.StatusOK},
			{"/api/version", http.StatusOK},
			{"/upstream", http.StatusFound},
			{"/ui", http.StatusPermanentRedirect},
		}
		for _, c := range checks {
			w := httptest.NewRecorder()
			s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, c.path, nil))
			if w.Code != c.want {
				t.Errorf("%s: status = %d, want %d", c.path, w.Code, c.want)
			}
		}

		// /ui/ must behave exactly as it does without webDir set.
		bare := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
		wBare := httptest.NewRecorder()
		bare.ServeHTTP(wBare, httptest.NewRequest(http.MethodGet, "/ui/", nil))
		wDir := httptest.NewRecorder()
		s.ServeHTTP(wDir, httptest.NewRequest(http.MethodGet, "/ui/", nil))
		if wBare.Code != wDir.Code {
			t.Errorf("/ui/: status = %d with webDir, want %d without", wDir.Code, wBare.Code)
		}
	})
}

func TestServer_WebDirEmpty(t *testing.T) {
	t.Run("preserves embedded portal at root", func(t *testing.T) {
		s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", w.Code)
		}
		body := w.Body.String()
		for _, want := range []string{"./ui/", "./upstream/image-gateway/"} {
			if !strings.Contains(body, want) {
				t.Errorf("portal body missing %q", want)
			}
		}
	})

	t.Run("preserves /studio redirect", func(t *testing.T) {
		s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/studio", nil))
		if w.Code != http.StatusFound {
			t.Fatalf("status = %d, want 302", w.Code)
		}
		if got := w.Header().Get("Location"); got != "upstream/image-gateway/" {
			t.Errorf("Location = %q, want upstream/image-gateway/", got)
		}
	})

	t.Run("SPA paths are not registered without webDir", func(t *testing.T) {
		s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
		for _, path := range []string{"/chat", "/docs", "/ops", "/assets/app.js", "/favicon.svg", "/site.webmanifest"} {
			w := httptest.NewRecorder()
			s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
			if w.Code == http.StatusOK {
				t.Errorf("%s: status = 200; route must not exist without webDir", path)
			}
		}
	})
}

func TestServer_WebDirOption(t *testing.T) {
	s := &Server{}
	WithWebDir("/tmp/does-not-matter")(s)
	if s.webDir != "/tmp/does-not-matter" {
		t.Errorf("webDir = %q, want /tmp/does-not-matter", s.webDir)
	}
}
