package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mostlygeek/llama-swap/internal/perf"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServer_APIEnvironmentAndSnapshot(t *testing.T) {
	diskDev := perf.Device{Kind: perf.DeviceDisk, ID: "disk:/", Index: 0, Name: "/"}
	s := newTestServer(newStubRouter(nil, ""), newStubRouter(nil, ""))
	s.perf = &fakePerf{
		enabled: true,
		snapshot: []perf.Metric{
			tm(perf.MetricCPUUtil, core0, 20, perfT0),
			tm(perf.MetricCPUUtil, core1, 40, perfT0),
			tm(perf.MetricMemTotal, sysDevice, 16*mib, perfT0),
			tm(perf.MetricMemUsed, sysDevice, 8*mib, perfT0),
			tm(perf.MetricDiskTotal, diskDev, 100*mib, perfT0),
			tm(perf.MetricDiskUsed, diskDev, 25*mib, perfT0),
			tm(perf.MetricDiskFree, diskDev, 75*mib, perfT0),
			tm(perf.MetricDiskUtil, diskDev, 25, perfT0),
			tm(perf.MetricGPUTemp, nvidiaGPU, 62, perfT0),
		},
	}

	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/environment", nil))
	require.Equal(t, http.StatusOK, w.Code)

	var env environmentResponse
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &env))
	assert.True(t, env.PerfEnabled)
	require.NotNil(t, env.Host.CPUUtilPercent)
	assert.InDelta(t, 30.0, *env.Host.CPUUtilPercent, 0.01)
	require.NotNil(t, env.Host.MemUsedPercent)
	assert.InDelta(t, 50.0, *env.Host.MemUsedPercent, 0.01)
	require.Len(t, env.Disks, 1)
	assert.Equal(t, "/", env.Disks[0].Mount)
	assert.InDelta(t, 25.0, env.Disks[0].UsedPercent, 0.01)
	require.Len(t, env.GPUs, 1)
	assert.Equal(t, nvidiaGPU.Name, env.GPUs[0].Name)

	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/performance/snapshot", nil))
	require.Equal(t, http.StatusOK, w.Code)
	var snap apiPerfSnapshotResponse
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &snap))
	assert.True(t, snap.Enabled)
	assert.Len(t, snap.Metrics, 9)

	var prom strings.Builder
	writePrometheus(&prom, s.perf.(*fakePerf).snapshot)
	assert.Contains(t, prom.String(), `llamaswap_disk_util_percent{mount="/"} 25`)
}
