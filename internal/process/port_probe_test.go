package process

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestResolveUpstreamPort_RebindsOccupiedPort(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	occupiedPort := ln.Addr().(*net.TCPAddr).Port
	portStr := strconv.Itoa(occupiedPort)
	proxyURL, err := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", occupiedPort))
	require.NoError(t, err)

	args := []string{"/usr/bin/server", "--host", "127.0.0.1", "--port", portStr}
	env := []string{"UPSTREAM_PORT=" + portStr}

	newArgs, newEnv, newURL, newCheck, newStop, chosen := resolveUpstreamPort(
		args, env, proxyURL, "/health/"+portStr, "kill "+portStr, nil, "demo",
	)

	assert.Greater(t, chosen, occupiedPort)
	chosenStr := strconv.Itoa(chosen)
	assert.Equal(t, chosenStr, newArgs[4])
	assert.Equal(t, "UPSTREAM_PORT="+chosenStr, newEnv[0])
	assert.Equal(t, chosenStr, newURL.Port())
	assert.Equal(t, "/health/"+chosenStr, newCheck)
	assert.Equal(t, "kill "+chosenStr, newStop)
}

func TestResolveUpstreamPort_SkipsExternalMockWithoutPortArg(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer ln.Close()

	occupiedPort := ln.Addr().(*net.TCPAddr).Port
	proxyURL, err := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", occupiedPort))
	require.NoError(t, err)

	args := []string{"sleep", "5"}
	_, _, newURL, _, _, chosen := resolveUpstreamPort(args, nil, proxyURL, "/health", "", nil, "mock")
	assert.Equal(t, occupiedPort, chosen)
	assert.Equal(t, strconv.Itoa(occupiedPort), newURL.Port())
}
