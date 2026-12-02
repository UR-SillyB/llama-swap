package server

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

// uiFS holds the UI build served under /ui/. Its value depends on build tags:
// embed.go embeds the real ui_dist build when compiled with `-tags embed_ui`,
// while embed_notag.go provides an empty filesystem for plain builds and tests.
// See those files for details.

// acceptsEncoding reports whether an Accept-Encoding header offers enc.
func acceptsEncoding(acceptEncoding, enc string) bool {
	for _, part := range strings.Split(acceptEncoding, ",") {
		if strings.EqualFold(strings.TrimSpace(strings.SplitN(part, ";", 2)[0]), enc) {
			return true
		}
	}
	return false
}

// acceptsBrotli reports whether the client accepts brotli. Brotli is the only
// encoding the UI build pre-compresses; clients without it get the original
// file uncompressed.
func acceptsBrotli(acceptEncoding string) bool {
	return acceptsEncoding(acceptEncoding, "br")
}

// Cache-Control policies for the UI build (docs/development/ui-redesign.md
// 8.1). Hashed asset names can be cached forever, index.html must be
// revalidated on every use, and the remaining root-level files (favicons,
// manifest) are stable enough for a one day lifetime.
const (
	assetsCacheControl   = "public, max-age=31536000, immutable"
	indexCacheControl    = "no-cache"
	rootFileCacheControl = "public, max-age=86400"
)

// serveCompressedFile serves name from fsys, preferring a pre-compressed
// sibling (name+".br") when the client accepts brotli. It returns an error
// without writing a response when name cannot be served, so callers can fall
// back (e.g. SPA routing).
func serveCompressedFile(fsys http.FileSystem, w http.ResponseWriter, r *http.Request, name string) error {
	if acceptsBrotli(r.Header.Get("Accept-Encoding")) {
		if cf, err := fsys.Open(name + ".br"); err == nil {
			defer cf.Close()
			if stat, err := cf.Stat(); err == nil && !stat.IsDir() {
				w.Header().Set("Content-Encoding", "br")
				w.Header().Add("Vary", "Accept-Encoding")
				setCacheHeaders(w, name, "br", cf)
				http.ServeContent(w, r, name, stat.ModTime(), cf)
				return nil
			}
		}
	}

	file, err := fsys.Open(name)
	if err != nil {
		return err
	}
	defer file.Close()

	stat, err := file.Stat()
	if err != nil {
		return err
	}
	if stat.IsDir() {
		return fs.ErrNotExist
	}

	// Identity responses are negotiated by Accept-Encoding too, so a shared
	// cache must never hand the brotli bytes to a client that cannot decode
	// them. Declare Vary on both representations.
	w.Header().Add("Vary", "Accept-Encoding")
	setCacheHeaders(w, name, "id", file)
	http.ServeContent(w, r, name, stat.ModTime(), file)
	return nil
}

// setCacheHeaders sets the caching headers for name being served with
// encoding enc ("br" or "id"), before http.ServeContent runs so it can answer
// If-None-Match with a 304 that keeps Cache-Control and ETag.
func setCacheHeaders(w http.ResponseWriter, name, enc string, f io.ReadSeeker) {
	switch {
	case strings.HasPrefix(name, "assets/"):
		// Asset file names carry a content hash, so their content never changes.
		w.Header().Set("Cache-Control", assetsCacheControl)
	case name == "index.html":
		// Browsers must revalidate index.html to pick up newly hashed assets.
		w.Header().Set("Cache-Control", indexCacheControl)
		if etag, ok := etagFor(f, enc); ok {
			w.Header().Set("ETag", etag)
		}
	default:
		w.Header().Set("Cache-Control", rootFileCacheControl)
	}
}

// etagFor returns a strong ETag for the body of f: the first 16 hex chars of
// its sha256, suffixed with the encoding so the brotli and identity
// representations of one URL never share an ETag. It is computed per request:
// serveCompressedFile takes arbitrary http.FileSystem values, so a package
// level cache keyed by name (plus encoding) would leak ETags between them;
// only index.html is hashed and it is about a kilobyte.
func etagFor(f io.ReadSeeker, enc string) (string, bool) {
	h := sha256.New()
	_, copyErr := io.Copy(h, f)
	// Rewind unconditionally: http.ServeContent copies from the reader's
	// current offset, so the body must stay intact even if hashing failed.
	_, seekErr := f.Seek(0, io.SeekStart)
	if copyErr != nil || seekErr != nil {
		return "", false
	}
	sum := hex.EncodeToString(h.Sum(nil))
	return `"` + sum[:16] + "-" + enc + `"`, true
}

// handleUI serves the embedded SPA under /ui/.
func (s *Server) handleUI(w http.ResponseWriter, r *http.Request) {
	serveUI(uiFS, w, r)
}

// serveUI serves the SPA from fsys. Real files are served with compression
// support; unknown paths without a file extension fall back to index.html so
// client-side routing works.
func serveUI(fsys http.FileSystem, w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/ui/")
	if name == "" {
		name = "index.html"
	}

	if err := serveCompressedFile(fsys, w, r, name); err != nil {
		if strings.Contains(path.Base(name), ".") {
			http.NotFound(w, r)
			return
		}
		if err := serveCompressedFile(fsys, w, r, "index.html"); err != nil {
			http.NotFound(w, r)
		}
	}
}

// serveFavicon serves the /favicon.ico file from fsys with the same daily
// cache policy as the other root-level UI files.
func serveFavicon(fsys http.FileSystem, w http.ResponseWriter, r *http.Request) error {
	return serveCompressedFile(fsys, w, r, "favicon.ico")
}

// handleFavicon serves /favicon.ico from the embedded UI build.
func (s *Server) handleFavicon(w http.ResponseWriter, r *http.Request) {
	if err := serveFavicon(uiFS, w, r); err != nil {
		http.NotFound(w, r)
	}
}
