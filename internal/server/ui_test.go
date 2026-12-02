package server

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

func TestServer_AcceptsBrotli(t *testing.T) {
	cases := []struct {
		accept string
		want   bool
	}{
		{"", false},
		{"gzip", false},
		{"deflate", false},
		{"brotli", false},
		{"gzip, deflate, br", true},
		{"br;q=1.0, gzip;q=0.8", true},
	}
	for _, c := range cases {
		if got := acceptsBrotli(c.accept); got != c.want {
			t.Errorf("acceptsBrotli(%q) = %v, want %v", c.accept, got, c.want)
		}
	}
}

func uiTestFS() http.FileSystem {
	return http.FS(fstest.MapFS{
		"index.html":                {Data: []byte("<html>app</html>")},
		"index.html.br":             {Data: []byte("<html>app-brotli</html>")},
		"app.js":                    {Data: []byte("plain")},
		"app.js.br":                 {Data: []byte("brotli")},
		"assets/index-abc123.js":    {Data: []byte("asset")},
		"assets/index-abc123.js.br": {Data: []byte("asset-brotli")},
		"favicon.ico":               {Data: []byte("icon")},
	})
}

func serveUIRequest(t *testing.T, path, acceptEncoding string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if acceptEncoding != "" {
		req.Header.Set("Accept-Encoding", acceptEncoding)
	}
	w := httptest.NewRecorder()
	serveUI(uiTestFS(), w, req)
	return w
}

// etagOf returns the ETag serveCompressedFile is expected to set for body
// served with the given encoding ("br" or "id").
func etagOf(t *testing.T, body, enc string) string {
	t.Helper()
	sum := sha256.Sum256([]byte(body))
	return `"` + hex.EncodeToString(sum[:])[:16] + "-" + enc + `"`
}

func TestServer_ServeUI_File(t *testing.T) {
	w := serveUIRequest(t, "/ui/app.js", "")
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	if w.Body.String() != "plain" {
		t.Errorf("body = %q, want plain", w.Body.String())
	}
}

func TestServer_ServeUI_Brotli(t *testing.T) {
	w := serveUIRequest(t, "/ui/app.js", "gzip, br")
	if got := w.Header().Get("Content-Encoding"); got != "br" {
		t.Fatalf("Content-Encoding = %q, want br", got)
	}
	if w.Body.String() != "brotli" {
		t.Errorf("body = %q, want brotli", w.Body.String())
	}
}

func TestServer_ServeUI_GzipOnlyClientGetsPlain(t *testing.T) {
	w := serveUIRequest(t, "/ui/app.js", "gzip, deflate")
	if got := w.Header().Get("Content-Encoding"); got != "" {
		t.Fatalf("Content-Encoding = %q, want empty", got)
	}
	if w.Body.String() != "plain" {
		t.Errorf("body = %q, want plain", w.Body.String())
	}
}

func TestServer_ServeUI_IndexAndRoot(t *testing.T) {
	for _, path := range []string{"/ui/", "/ui/index.html"} {
		w := serveUIRequest(t, path, "")
		if w.Code != http.StatusOK || w.Body.String() != "<html>app</html>" {
			t.Errorf("%s: status=%d body=%q", path, w.Code, w.Body.String())
		}
	}
}

func TestServer_ServeUI_SPAFallback(t *testing.T) {
	w := serveUIRequest(t, "/ui/models", "")
	if w.Code != http.StatusOK || w.Body.String() != "<html>app</html>" {
		t.Errorf("SPA fallback: status=%d body=%q", w.Code, w.Body.String())
	}
}

func TestServer_ServeUI_MissingFile(t *testing.T) {
	w := serveUIRequest(t, "/ui/missing.js", "")
	if w.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404", w.Code)
	}
}

func TestServer_ServeUI_AssetsImmutable(t *testing.T) {
	for _, accept := range []string{"", "gzip, br"} {
		w := serveUIRequest(t, "/ui/assets/index-abc123.js", accept)
		if w.Code != http.StatusOK {
			t.Fatalf("accept=%q: status = %d, want 200", accept, w.Code)
		}
		if got := w.Header().Get("Cache-Control"); got != "public, max-age=31536000, immutable" {
			t.Errorf("accept=%q: Cache-Control = %q, want immutable one year", accept, got)
		}
		want := "asset"
		if acceptsBrotli(accept) {
			want = "asset-brotli"
		}
		if w.Body.String() != want {
			t.Errorf("accept=%q: body = %q, want %q", accept, w.Body.String(), want)
		}
	}
}

func TestServer_ServeUI_IndexNoCacheETag(t *testing.T) {
	wantETag := etagOf(t, "<html>app</html>", "id")
	for _, path := range []string{"/ui/", "/ui/index.html"} {
		w := serveUIRequest(t, path, "")
		if w.Code != http.StatusOK {
			t.Fatalf("%s: status = %d, want 200", path, w.Code)
		}
		if got := w.Header().Get("Cache-Control"); got != "no-cache" {
			t.Errorf("%s: Cache-Control = %q, want no-cache", path, got)
		}
		if got := w.Header().Get("ETag"); got != wantETag {
			t.Errorf("%s: ETag = %q, want %q", path, got, wantETag)
		}
		if w.Body.String() != "<html>app</html>" {
			t.Errorf("%s: body = %q, want intact after hashing", path, w.Body.String())
		}
	}
}

func TestServer_ServeUI_IndexNotModified(t *testing.T) {
	w := serveUIRequest(t, "/ui/", "")
	etag := w.Header().Get("ETag")
	if etag == "" {
		t.Fatal("no ETag on initial index.html response")
	}

	req := httptest.NewRequest(http.MethodGet, "/ui/", nil)
	req.Header.Set("If-None-Match", etag)
	rec := httptest.NewRecorder()
	serveUI(uiTestFS(), rec, req)
	if rec.Code != http.StatusNotModified {
		t.Errorf("If-None-Match: status = %d, want 304", rec.Code)
	}
	if rec.Body.Len() != 0 {
		t.Errorf("If-None-Match: body = %q, want empty", rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Errorf("If-None-Match: Cache-Control = %q, want kept", got)
	}
	if got := rec.Header().Get("ETag"); got != etag {
		t.Errorf("If-None-Match: ETag = %q, want kept", got)
	}

	req = httptest.NewRequest(http.MethodGet, "/ui/", nil)
	req.Header.Set("If-None-Match", `"no-such-etag"`)
	rec = httptest.NewRecorder()
	serveUI(uiTestFS(), rec, req)
	if rec.Code != http.StatusOK {
		t.Errorf("wrong ETag: status = %d, want 200", rec.Code)
	}
	if rec.Body.String() != "<html>app</html>" {
		t.Errorf("wrong ETag: body = %q, want full index.html", rec.Body.String())
	}
}

func TestServer_ServeUI_ETagDiffersByEncoding(t *testing.T) {
	br := serveUIRequest(t, "/ui/", "gzip, br")
	id := serveUIRequest(t, "/ui/", "gzip")
	if got := br.Header().Get("Content-Encoding"); got != "br" {
		t.Fatalf("Content-Encoding = %q, want br", got)
	}
	brETag := br.Header().Get("ETag")
	idETag := id.Header().Get("ETag")
	if want := etagOf(t, "<html>app-brotli</html>", "br"); brETag != want {
		t.Errorf("br ETag = %q, want %q", brETag, want)
	}
	if want := etagOf(t, "<html>app</html>", "id"); idETag != want {
		t.Errorf("id ETag = %q, want %q", idETag, want)
	}
	if brETag == idETag {
		t.Errorf("br and identity ETags are both %q, want them to differ", brETag)
	}
}

func TestServer_ServeUI_RootDailyCache(t *testing.T) {
	w := serveUIRequest(t, "/ui/favicon.ico", "")
	if w.Code != http.StatusOK || w.Body.String() != "icon" {
		t.Fatalf("status = %d body = %q, want 200 icon", w.Code, w.Body.String())
	}
	if got := w.Header().Get("Cache-Control"); got != "public, max-age=86400" {
		t.Errorf("Cache-Control = %q, want daily", got)
	}

	// /favicon.ico is served by its own handler with the same policy.
	req := httptest.NewRequest(http.MethodGet, "/favicon.ico", nil)
	rec := httptest.NewRecorder()
	if err := serveFavicon(uiTestFS(), rec, req); err != nil {
		t.Fatalf("serveFavicon: %v", err)
	}
	if rec.Code != http.StatusOK || rec.Body.String() != "icon" {
		t.Fatalf("favicon handler: status = %d body = %q, want 200 icon", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "public, max-age=86400" {
		t.Errorf("favicon handler: Cache-Control = %q, want daily", got)
	}
}

func TestServer_ServeUI_VaryOnIdentity(t *testing.T) {
	for _, path := range []string{"/ui/app.js", "/ui/", "/ui/favicon.ico"} {
		w := serveUIRequest(t, path, "gzip, deflate")
		if got := w.Header().Get("Vary"); got != "Accept-Encoding" {
			t.Errorf("%s: Vary = %q, want Accept-Encoding", path, got)
		}
	}
}

func TestServer_ServeUI_SPAFallbackCacheHeaders(t *testing.T) {
	w := serveUIRequest(t, "/ui/models", "")
	if w.Code != http.StatusOK || w.Body.String() != "<html>app</html>" {
		t.Fatalf("status = %d body = %q, want 200 index.html", w.Code, w.Body.String())
	}
	if got := w.Header().Get("Cache-Control"); got != "no-cache" {
		t.Errorf("Cache-Control = %q, want no-cache", got)
	}
	if want := etagOf(t, "<html>app</html>", "id"); w.Header().Get("ETag") != want {
		t.Errorf("ETag = %q, want %q", w.Header().Get("ETag"), want)
	}
	if got := w.Header().Get("Vary"); got != "Accept-Encoding" {
		t.Errorf("Vary = %q, want Accept-Encoding", got)
	}
}
