package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServer_HealthAndReadyDraining(t *testing.T) {
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))

	for _, path := range []string{"/health", "/ready", "/wol-health"} {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		assert.Equal(t, http.StatusOK, w.Code, "path=%s", path)
	}

	s.BeginShutdown()

	for _, path := range []string{"/health", "/ready", "/wol-health"} {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		assert.Equal(t, http.StatusServiceUnavailable, w.Code, "draining path=%s", path)
	}
}

func TestServer_LifecycleEndpoints(t *testing.T) {
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))

	var reloaded atomic.Int32
	var shutdownCalled atomic.Bool
	shutdownDone := make(chan struct{})
	s.SetLifecycleHooks(LifecycleHooks{
		OnReload: func() error {
			if reloaded.Add(1) == 2 {
				return errors.New("reload error")
			}
			return nil
		},
		OnShutdown: func() {
			if shutdownCalled.CompareAndSwap(false, true) {
				close(shutdownDone)
			}
		},
	})

	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/server/status", nil))
	require.Equal(t, http.StatusOK, w.Code)
	var status serverStatusResponse
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &status))
	assert.Equal(t, "ready", status.Status)
	assert.False(t, status.Draining)
	assert.Positive(t, status.PID)

	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/server/reload", nil))
	require.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), `"reloaded"`)

	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/server/reload", nil))
	require.Equal(t, http.StatusInternalServerError, w.Code)

	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/server/shutdown", nil))
	require.Equal(t, http.StatusAccepted, w.Code)
	assert.True(t, s.IsDraining())
	<-shutdownDone
}
