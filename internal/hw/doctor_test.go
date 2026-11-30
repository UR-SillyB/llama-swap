package hw

import (
	"context"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRunDoctor(t *testing.T) {
	rep := RunDoctor(context.Background(), DoctorOptions{})
	require.NotNil(t, rep)
	assert.NotEmpty(t, rep.OS)
	assert.NotEmpty(t, rep.Checks)

	seen := map[string]bool{}
	for _, c := range rep.Checks {
		seen[c.ID] = true
		assert.NotEmpty(t, c.Name)
		assert.Contains(t, []DoctorStatus{DoctorPass, DoctorWarn, DoctorFail, DoctorInfo}, c.Status)
	}
	assert.True(t, seen["ram"])
	assert.True(t, seen["swap"])
	assert.True(t, seen["disk_space"])
}
