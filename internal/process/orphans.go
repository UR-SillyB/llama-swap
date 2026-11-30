package process

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/mostlygeek/llama-swap/internal/config"
	gopsproc "github.com/shirou/gopsutil/v4/process"
)

// OrphanProcess describes an unmanaged OS process matching a configured
// upstream model command (typically left over from a prior hard crash).
type OrphanProcess struct {
	ModelID string `json:"model_id"`
	PID     int    `json:"pid"`
	PPID    int    `json:"ppid,omitempty"`
	Name    string `json:"name,omitempty"`
	Cmdline string `json:"cmdline"`
	Killed  bool   `json:"killed"`
	Error   string `json:"error,omitempty"`
}

type orphanSignature struct {
	modelID      string
	execBasename string
	fingerprints []string
}

func buildOrphanSignatures(models map[string]config.ModelConfig) []orphanSignature {
	sigs := make([]orphanSignature, 0, len(models))
	for id, mc := range models {
		args, err := mc.SanitizedCommand()
		if err != nil || len(args) == 0 {
			continue
		}
		exe := strings.ToLower(filepath.Base(args[0]))
		if exe == "" || exe == "." {
			continue
		}
		var prints []string
		for _, arg := range args[1:] {
			lower := strings.ToLower(strings.TrimSpace(arg))
			if lower == "" {
				continue
			}
			// Require a specific model/profile/script fingerprint so we never kill
			// unrelated instances of python/bash/engine running a different model.
			isArtifact := strings.HasSuffix(lower, ".gguf") ||
				strings.HasSuffix(lower, ".basalt") ||
				strings.HasSuffix(lower, ".ninfer") ||
				strings.HasSuffix(lower, ".strata") ||
				strings.HasSuffix(lower, ".safetensors") ||
				strings.HasSuffix(lower, ".bin") ||
				strings.HasSuffix(lower, ".json") ||
				strings.HasSuffix(lower, ".yaml") ||
				strings.HasSuffix(lower, ".yml") ||
				strings.HasSuffix(lower, ".py")
			if isArtifact {
				prints = append(prints, lower)
				base := strings.ToLower(filepath.Base(arg))
				if base != "" && base != "." && base != lower {
					prints = append(prints, base)
				}
			}
		}
		if len(prints) == 0 {
			continue
		}
		sigs = append(sigs, orphanSignature{
			modelID:      id,
			execBasename: exe,
			fingerprints: prints,
		})
	}
	return sigs
}

func matchOrphanCmdline(sigs []orphanSignature, cmdline string) (string, bool) {
	lower := strings.ToLower(cmdline)
	if strings.TrimSpace(lower) == "" {
		return "", false
	}
	// Never match llama-swap itself.
	if strings.Contains(lower, "llama-swap") {
		return "", false
	}
	for _, s := range sigs {
		if !strings.Contains(lower, s.execBasename) {
			continue
		}
		for _, fp := range s.fingerprints {
			if strings.Contains(lower, fp) {
				return s.modelID, true
			}
		}
	}
	return "", false
}

// FindOrphanProcesses inspects running OS processes and returns any whose
// command line matches a configured model's executable AND model/profile
// artifact, excluding self and any PID actively managed by llama-swap.
func FindOrphanProcesses(ctx context.Context, models map[string]config.ModelConfig, activePIDs map[int]bool) ([]OrphanProcess, error) {
	sigs := buildOrphanSignatures(models)
	if len(sigs) == 0 {
		return nil, nil
	}

	procs, err := gopsproc.ProcessesWithContext(ctx)
	if err != nil {
		return nil, err
	}

	selfPID := os.Getpid()
	var orphans []OrphanProcess
	for _, p := range procs {
		pid := int(p.Pid)
		if pid <= 0 || pid == selfPID || activePIDs[pid] {
			continue
		}
		ppid32, _ := p.PpidWithContext(ctx)
		if int(ppid32) == selfPID {
			continue
		}
		cmdline, err := p.CmdlineWithContext(ctx)
		if err != nil || strings.TrimSpace(cmdline) == "" {
			continue
		}
		modelID, matched := matchOrphanCmdline(sigs, cmdline)
		if !matched {
			continue
		}
		name, _ := p.NameWithContext(ctx)
		orphans = append(orphans, OrphanProcess{
			ModelID: modelID,
			PID:     pid,
			PPID:    int(ppid32),
			Name:    name,
			Cmdline: cmdline,
		})
	}
	return orphans, nil
}

// CleanupOrphanProcesses finds unmanaged orphaned upstream engine processes
// matching configured models and gracefully terminates (then force-kills if
// needed) them unless dryRun is true.
func CleanupOrphanProcesses(ctx context.Context, models map[string]config.ModelConfig, activePIDs map[int]bool, dryRun bool) ([]OrphanProcess, error) {
	orphans, err := FindOrphanProcesses(ctx, models, activePIDs)
	if err != nil || len(orphans) == 0 || dryRun {
		return orphans, err
	}

	for i := range orphans {
		p, err := gopsproc.NewProcessWithContext(ctx, int32(orphans[i].PID))
		if err != nil {
			orphans[i].Error = err.Error()
			continue
		}
		if err := p.TerminateWithContext(ctx); err != nil {
			// Fall back to direct kill if graceful terminate failed.
			if kerr := p.KillWithContext(ctx); kerr != nil {
				orphans[i].Error = kerr.Error()
				continue
			}
			orphans[i].Killed = true
			continue
		}

		deadline := time.Now().Add(3 * time.Second)
		exited := false
		for time.Now().Before(deadline) {
			running, rerr := p.IsRunningWithContext(ctx)
			if rerr != nil || !running {
				exited = true
				break
			}
			time.Sleep(100 * time.Millisecond)
		}
		if !exited {
			if kerr := p.KillWithContext(ctx); kerr != nil {
				orphans[i].Error = kerr.Error()
				continue
			}
		}
		orphans[i].Killed = true
	}
	return orphans, nil
}
