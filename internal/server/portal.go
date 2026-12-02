package server

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"net/http"
	"sync"
)

//go:embed portal.html
var portalHTML []byte

// The portal is a static page of a few tens of kilobytes; compressing it once
// keeps repeat visits cheap without paying for it on every request.
var (
	portalOnce sync.Once
	portalGzip []byte
)

func portalResponseBody(acceptEncoding string) ([]byte, string) {
	portalOnce.Do(func() {
		var buf bytes.Buffer
		writer, err := gzip.NewWriterLevel(&buf, gzip.BestCompression)
		if err != nil {
			return
		}
		if _, err := writer.Write(portalHTML); err != nil {
			return
		}
		if err := writer.Close(); err != nil {
			return
		}
		portalGzip = buf.Bytes()
	})
	if len(portalGzip) > 0 && acceptsEncoding(acceptEncoding, "gzip") {
		return portalGzip, "gzip"
	}
	return portalHTML, ""
}

// handlePortal serves the landing navigation portal at /.
func (s *Server) handlePortal(w http.ResponseWriter, r *http.Request) {
	body, encoding := portalResponseBody(r.Header.Get("Accept-Encoding"))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Add("Vary", "Accept-Encoding")
	if encoding != "" {
		w.Header().Set("Content-Encoding", encoding)
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
}
