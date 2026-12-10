package server

import (
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// webDirSafeName validates a request-derived file name against webDir. The
// name is untrusted input: any ".." segment is rejected outright rather than
// cleaned away, so /assets/../../etc/passwd can never escape the web root.
// It returns the cleaned relative path (slash-separated) or false.
func webDirSafeName(name string) (string, bool) {
	name = strings.TrimPrefix(name, "/")
	for _, seg := range strings.Split(name, "/") {
		if seg == ".." || seg == "." {
			return "", false
		}
	}
	cleaned := path.Clean(name)
	if cleaned == "." || cleaned == "/" || !fs.ValidPath(cleaned) {
		return "", false
	}
	return cleaned, true
}

// webDirResolve joins a validated name onto s.webDir and double-checks with
// filepath.Rel that the result stays inside the web directory.
func (s *Server) webDirResolve(name string) (string, bool) {
	cleaned, ok := webDirSafeName(name)
	if !ok {
		return "", false
	}
	root := filepath.Clean(s.webDir)
	full := filepath.Join(root, filepath.FromSlash(cleaned))
	rel, err := filepath.Rel(root, full)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", false
	}
	return full, true
}

// serveWebDirFile serves name from s.webDir, preferring a pre-compressed
// sibling (.br, then .gz) when the client accepts that encoding and the
// sibling exists. cacheControl is the Cache-Control policy for the logical
// file. It reports whether a file was served; on false the caller decides the
// fallback (e.g. 404 or the embedded handler).
func (s *Server) serveWebDirFile(w http.ResponseWriter, r *http.Request, name, cacheControl string) bool {
	full, ok := s.webDirResolve(name)
	if !ok {
		return false
	}

	accept := r.Header.Get("Accept-Encoding")
	for _, cand := range []struct{ enc, ext string }{{"br", ".br"}, {"gzip", ".gz"}} {
		if !acceptsEncoding(accept, cand.enc) {
			continue
		}
		f, err := os.Open(full + cand.ext)
		if err != nil {
			continue
		}
		stat, err := f.Stat()
		if err != nil || stat.IsDir() {
			f.Close()
			continue
		}
		defer f.Close()
		setWebDirHeaders(w, name, cacheControl, cand.enc)
		http.ServeContent(w, r, name, stat.ModTime(), f)
		return true
	}

	f, err := os.Open(full)
	if err != nil {
		return false
	}
	defer f.Close()
	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		return false
	}
	setWebDirHeaders(w, name, cacheControl, "")
	http.ServeContent(w, r, name, stat.ModTime(), f)
	return true
}

// setWebDirHeaders writes the response headers for name served with encoding
// enc ("br", "gzip", or "" for identity) before http.ServeContent runs.
func setWebDirHeaders(w http.ResponseWriter, name, cacheControl, enc string) {
	if ct := mime.TypeByExtension(path.Ext(name)); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	w.Header().Set("Cache-Control", cacheControl)
	w.Header().Add("Vary", "Accept-Encoding")
	if enc != "" {
		w.Header().Set("Content-Encoding", enc)
	}
}

// handleWebDirIndex serves <webDir>/index.html at / with no-cache, mirroring
// the embedded portal's policy: the SPA entry point must be revalidated so
// browsers pick up newly hashed assets.
func (s *Server) handleWebDirIndex(w http.ResponseWriter, r *http.Request) {
	if !s.serveWebDirFile(w, r, "index.html", indexCacheControl) {
		http.NotFound(w, r)
	}
}

// handleWebDirSPA serves <webDir>/index.html for client-side routes, letting
// the SPA router take over deep links like /chat/123.
func (s *Server) handleWebDirSPA(w http.ResponseWriter, r *http.Request) {
	s.handleWebDirIndex(w, r)
}

// handleWebDirAsset serves files under /assets/ with the immutable cache
// policy: build output there carries a content hash, so its content never
// changes.
func (s *Server) handleWebDirAsset(w http.ResponseWriter, r *http.Request) {
	name, ok := strings.CutPrefix(r.URL.Path, "/assets/")
	if !ok || name == "" {
		http.NotFound(w, r)
		return
	}
	if !s.serveWebDirFile(w, r, "assets/"+name, assetsCacheControl) {
		http.NotFound(w, r)
	}
}

// handleWebDirRootFile serves a root-level file (favicon, manifest) from
// webDir with the daily cache policy. When the file is absent and fallback is
// set, the embedded handler answers instead.
func (s *Server) handleWebDirRootFile(name string, fallback http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.serveWebDirFile(w, r, name, rootFileCacheControl) {
			return
		}
		if fallback != nil {
			fallback(w, r)
			return
		}
		http.NotFound(w, r)
	}
}
