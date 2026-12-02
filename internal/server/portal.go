package server

import (
	_ "embed"
	"net/http"
)

//go:embed portal.html
var portalHTML []byte

// handlePortal serves the landing navigation portal at /.
func (s *Server) handlePortal(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(portalHTML)
}
