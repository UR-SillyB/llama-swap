import { describe, expect, it } from "vitest";
import {
  extractSystemTelemetry,
  formatGiB,
  isNonComputeGpu,
  selectComputeEnvGpus,
  selectComputeSnapshotGpus,
} from "./gpuFilter";
import type { EnvironmentResponse, PerformanceSnapshot } from "./types";

const GIB = 1024 * 1024 * 1024;

describe("gpuFilter", () => {
  it("excludes AMD Granite Ridge iGPU and preserves RTX 5090 D", () => {
    expect(isNonComputeGpu("AMD Granite Ridge [Radeon Graphics]")).toBe(true);
    expect(isNonComputeGpu("Intel UHD Graphics 770")).toBe(true);
    expect(isNonComputeGpu("NVIDIA GeForce RTX 5090 D")).toBe(false);
    expect(isNonComputeGpu("AMD Radeon RX 7900 XTX")).toBe(false);
  });

  it("computes discrete VRAM separately from shared iGPU GTT", () => {
    const snap: PerformanceSnapshot = {
      enabled: true,
      now: Date.now(),
      devices: [
        { id: "gpu:0", kind: "gpu", index: 0, name: "NVIDIA GeForce RTX 5090 D" },
        { id: "gpu:1", kind: "gpu", index: 1, name: "AMD Granite Ridge [Radeon Graphics]" },
        { id: "sys:0", kind: "system", index: 0, name: "Linux" },
      ],
      metrics: [
        { device: "gpu:0", metric: "gpu.mem.used", value: 26 * GIB, unit: "bytes", source: "nvidia-smi", time_ms: 1 },
        { device: "gpu:0", metric: "gpu.mem.total", value: 32 * GIB, unit: "bytes", source: "nvidia-smi", time_ms: 1 },
        { device: "gpu:0", metric: "gpu.util", value: 42, unit: "percent", source: "nvidia-smi", time_ms: 1 },
        { device: "gpu:0", metric: "gpu.temp", value: 58, unit: "celsius", source: "nvidia-smi", time_ms: 1 },
        { device: "gpu:1", metric: "gpu.mem.used", value: 1 * GIB, unit: "bytes", source: "sysfs", time_ms: 1 },
        { device: "gpu:1", metric: "gpu.mem.total", value: 68 * GIB, unit: "bytes", source: "sysfs", time_ms: 1 },
        { device: "sys:0", metric: "mem.used", value: 30 * GIB, unit: "bytes", source: "procfs", time_ms: 1 },
        { device: "sys:0", metric: "mem.total", value: 135 * GIB, unit: "bytes", source: "procfs", time_ms: 1 },
      ],
    };

    const gpu = selectComputeSnapshotGpus(snap);
    expect(gpu?.label).toBe("RTX 5090 D");
    expect(gpu?.count).toBe(1);
    expect(gpu?.filteredOutCount).toBe(1);
    expect(formatGiB(gpu?.total)).toBe("32.0");
    expect(Math.round(gpu?.memPercent ?? 0)).toBe(81);

    const env = {
      host: { cpu_util_percent: 18.4, load_1m: 1.2 },
      gpus: [
        { id: "gpu:0", index: 0, name: "NVIDIA GeForce RTX 5090 D", source: "nvidia-smi", mem_used_bytes: 26 * GIB, mem_total_bytes: 32 * GIB },
        { id: "gpu:1", index: 1, name: "AMD Granite Ridge [Radeon Graphics]", source: "sysfs", mem_used_bytes: 1 * GIB, mem_total_bytes: 68 * GIB },
      ],
    } as EnvironmentResponse;

    expect(selectComputeEnvGpus(env)?.label).toBe("RTX 5090 D");
    const sys = extractSystemTelemetry(snap, env);
    expect(formatGiB(sys.total)).toBe("135.0");
    expect(sys.cpu).toBe(18.4);
    expect(Math.round(sys.memPercent ?? 0)).toBe(22);
  });
});
