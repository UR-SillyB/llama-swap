package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServer_APIHardwareRefreshAndBenchmark(t *testing.T) {
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))

	// Before benchmark runs, GET /api/benchmark reports completed=false.
	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/benchmark", nil))
	require.Equal(t, http.StatusOK, w.Code)
	var before apiBenchmarkState
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &before))
	assert.False(t, before.Completed)

	// Refresh hardware snapshot on demand.
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/hardware/refresh", nil))
	require.Equal(t, http.StatusOK, w.Code)

	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/hardware", nil))
	require.Equal(t, http.StatusOK, w.Code)

	// Run machine benchmark.
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/benchmark", nil))
	require.Equal(t, http.StatusOK, w.Code)
	var after apiBenchmarkState
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &after))
	assert.True(t, after.Completed)
	require.NotNil(t, after.Result)
	assert.Positive(t, after.Result.CPU.GFLOPSEst)
	assert.Positive(t, after.Result.Memory.BandwidthMBps)
}
