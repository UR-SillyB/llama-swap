package process

import (
	"testing"

	"github.com/mostlygeek/llama-swap/internal/config"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOrphanSignatureMatching(t *testing.T) {
	models := map[string]config.ModelConfig{
		"coder": {
			Cmd: "/opt/engines/ninfer/ninfer-serve /models/Qwen3.8-27B.ninfer --host 127.0.0.1 --port 10001",
		},
		"hy4": {
			Cmd: "/opt/engines/strata/bin/strata serve --profile /opt/llm/hy4-flash-profile.json --port 10003",
		},
	}

	sigs := buildOrphanSignatures(models)
	require.Len(t, sigs, 2)

	id, ok := matchOrphanCmdline(sigs, "/opt/engines/ninfer/ninfer-serve /models/Qwen3.8-27B.ninfer --port 10001")
	assert.True(t, ok)
	assert.Equal(t, "coder", id)

	id, ok = matchOrphanCmdline(sigs, "python3 /opt/engines/strata/bin/strata serve --profile /opt/llm/hy4-flash-profile.json")
	assert.True(t, ok)
	assert.Equal(t, "hy4", id)

	// Unrelated model using the same binary must NOT match.
	_, ok = matchOrphanCmdline(sigs, "/opt/engines/ninfer/ninfer-serve /models/OtherModel.ninfer --port 9999")
	assert.False(t, ok)

	// llama-swap itself must never match.
	_, ok = matchOrphanCmdline(sigs, "llama-swap -config /opt/llm/config.yaml")
	assert.False(t, ok)
}
