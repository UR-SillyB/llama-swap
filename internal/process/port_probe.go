package process

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"

	"github.com/mostlygeek/llama-swap/internal/logmon"
)

func isLoopbackHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	return h == "" || h == "127.0.0.1" || h == "localhost" || h == "::1"
}

func tokenHasPort(s, portStr string) bool {
	if s == portStr {
		return true
	}
	for i := 0; i < len(s); i++ {
		idx := strings.Index(s[i:], portStr)
		if idx < 0 {
			return false
		}
		start := i + idx
		end := start + len(portStr)
		leftOK := start == 0 || s[start-1] < '0' || s[start-1] > '9'
		rightOK := end == len(s) || s[end] < '0' || s[end] > '9'
		if leftOK && rightOK {
			return true
		}
		i = start
	}
	return false
}

func replacePortToken(s, oldPort, newPort string) string {
	var b strings.Builder
	i := 0
	for i < len(s) {
		idx := strings.Index(s[i:], oldPort)
		if idx < 0 {
			b.WriteString(s[i:])
			break
		}
		start := i + idx
		end := start + len(oldPort)
		leftOK := start == 0 || s[start-1] < '0' || s[start-1] > '9'
		rightOK := end == len(s) || s[end] < '0' || s[end] > '9'
		if leftOK && rightOK {
			b.WriteString(s[i:start])
			b.WriteString(newPort)
			i = end
		} else {
			b.WriteString(s[i : start+1])
			i = start + 1
		}
	}
	return b.String()
}

func cmdOrEnvContainsPort(args, env []string, portStr string) bool {
	for _, a := range args {
		if tokenHasPort(a, portStr) {
			return true
		}
	}
	for _, e := range env {
		if tokenHasPort(e, portStr) {
			return true
		}
	}
	return false
}

func isTCPPortFree(port int) bool {
	if port < 1 || port > 65535 {
		return false
	}
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return false
	}
	_ = ln.Close()
	return true
}

func findNextFreeTCPPort(startPort, maxOffset int) (int, bool) {
	for offset := 1; offset <= maxOffset; offset++ {
		cand := startPort + offset
		if cand > 65535 {
			break
		}
		if isTCPPortFree(cand) {
			return cand, true
		}
	}
	return 0, false
}

// resolveUpstreamPort checks whether the auto-configured loopback upstream port
// is free at process launch time. When an external/orphan process already holds
// it, it automatically probes forward for a free local port and rewrites the
// launch args, env, proxy URL, checkEndpoint, and cmdStop copies consistently.
func resolveUpstreamPort(
	args []string,
	env []string,
	proxyURL *url.URL,
	checkEndpoint string,
	cmdStop string,
	logger *logmon.Monitor,
	modelID string,
) ([]string, []string, *url.URL, string, string, int) {
	if proxyURL == nil {
		return args, env, proxyURL, checkEndpoint, cmdStop, 0
	}
	portStr := proxyURL.Port()
	if portStr == "" {
		return args, env, proxyURL, checkEndpoint, cmdStop, 0
	}
	origPort, err := strconv.Atoi(portStr)
	if err != nil || origPort <= 0 {
		return args, env, proxyURL, checkEndpoint, cmdStop, 0
	}
	host := proxyURL.Hostname()
	if !isLoopbackHost(host) || !cmdOrEnvContainsPort(args, env, portStr) {
		return args, env, proxyURL, checkEndpoint, cmdStop, origPort
	}
	if isTCPPortFree(origPort) {
		return args, env, proxyURL, checkEndpoint, cmdStop, origPort
	}

	nextPort, ok := findNextFreeTCPPort(origPort, 200)
	if !ok {
		if logger != nil {
			logger.Warnf("<%s> port %d in use and no free fallback port found in +%d range", modelID, origPort, 200)
		}
		return args, env, proxyURL, checkEndpoint, cmdStop, origPort
	}

	newPortStr := strconv.Itoa(nextPort)
	newArgs := make([]string, len(args))
	for i, a := range args {
		newArgs[i] = replacePortToken(a, portStr, newPortStr)
	}
	newEnv := make([]string, len(env))
	for i, e := range env {
		newEnv[i] = replacePortToken(e, portStr, newPortStr)
	}
	urlCopy := *proxyURL
	if host != "" {
		urlCopy.Host = net.JoinHostPort(host, newPortStr)
	} else {
		urlCopy.Host = ":" + newPortStr
	}
	newCheck := replacePortToken(checkEndpoint, portStr, newPortStr)
	newStop := replacePortToken(cmdStop, portStr, newPortStr)

	if logger != nil {
		logger.Warnf("<%s> upstream port %d already in use; dynamically reassigned to %d", modelID, origPort, nextPort)
	}
	return newArgs, newEnv, &urlCopy, newCheck, newStop, nextPort
}
