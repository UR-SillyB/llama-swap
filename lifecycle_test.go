package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLifecycleControl_StatusReloadStop(t *testing.T) {
	dir := t.TempDir()
	pidPath := filepath.Join(dir, "llama-swap.pid")

	var reloaded atomic.Int32
	stopped := make(chan struct{})
	var stopOnce atomic.Bool

	cleanup, err := setupLifecycleControl(
		pidPath,
		func() any {
			return map[string]any{"pid": os.Getpid(), "status": "ready"}
		},
		func() error {
			if reloaded.Add(1) == 2 {
				return errors.New("bad reload")
			}
			return nil
		},
		func() {
			if stopOnce.CompareAndSwap(false, true) {
				close(stopped)
			}
		},
	)
	require.NoError(t, err)
	defer cleanup()

	// Duplicate startup with active PID file must fail.
	_, dupErr := setupLifecycleControl(pidPath, nil, nil, nil)
	require.ErrorContains(t, dupErr, "already running")

	var out bytes.Buffer
	code := runSignalCommand(pidPath, "status", &out)
	require.Equal(t, 0, code)
	var status map[string]any
	require.NoError(t, json.Unmarshal(out.Bytes(), &status))
	assert.Equal(t, "ready", status["status"])

	out.Reset()
	code = runSignalCommand(pidPath, "reload", &out)
	require.Equal(t, 0, code)
	assert.Contains(t, out.String(), "reloaded")

	out.Reset()
	code = runSignalCommand(pidPath, "reload", &out)
	require.Equal(t, 1, code)
	assert.Contains(t, out.String(), "bad reload")

	// Verify /stop triggers callback and cleanup removes PID & control files.
	ctlRaw, err := os.ReadFile(controlFilePath(pidPath))
	require.NoError(t, err)
	var info controlInfo
	require.NoError(t, json.Unmarshal(ctlRaw, &info))
	info.PID = 0 // do not wait on current test process PID exit
	out.Reset()
	code, handled := sendControlHTTP(info, "stop", &out)
	require.True(t, handled)
	require.Equal(t, 0, code)
	<-stopped

	cleanup()
	_, err = os.Stat(pidPath)
	assert.True(t, os.IsNotExist(err))
	_, err = os.Stat(controlFilePath(pidPath))
	assert.True(t, os.IsNotExist(err))
}
