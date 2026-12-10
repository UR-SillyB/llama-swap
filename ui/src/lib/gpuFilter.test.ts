import { describe, expect, it } from "vitest";
import {
	extractSystemTelemetry,
	formatGiB,
	isNonComputeGpu,
	selectComputeEnvGpus,
	selectComputeSnapshotGpus,
} from "./gpuFilter.js";
import type { EnvironmentResponse, PerformanceSnapshot } from "./types.js";

describe("gpuFilter", () => {
	it("identifies integrated and display-only GPUs while preserving discrete compute GPUs", () => {
		expect(isNonComputeGpu("AMD Granite Ridge [Radeon Graphics]")).toBe(true);
		expect(isNonComputeGpu("AMD Raphael")).toBe(true);
		expect(isNonComputeGpu("Intel UHD Graphics 770")).toBe(true);
		expect(isNonComputeGpu("ASPEED Graphics Family")).toBe(true);

		expect(isNonComputeGpu("NVIDIA GeForce RTX 5090 D")).toBe(false);
		expect(isNonComputeGpu("AMD Radeon RX 7900 XTX")).toBe(false);
		expect(isNonComputeGpu("AMD Instinct MI300X")).toBe(false);
		expect(isNonComputeGpu("Intel Arc A770")).toBe(false);
	});

	it("filters out integrated AMD Granite Ridge GTT memory from snapshot on ROG", () => {
		const snapshot: PerformanceSnapshot = {
			enabled: true,
			now: 1796785107023,
			devices: [
				{ id: "system", kind: "system", index: 0, name: "system" },
				{ id: "pci:0000:01:00.0", kind: "gpu", index: 0, name: "NVIDIA GeForce RTX 5090 D" },
				{ id: "pci:0000:79:00.0", kind: "gpu", index: 0, name: "AMD Granite Ridge [Radeon Graphics]" },
			],
			metrics: [
				{ device: "pci:0000:79:00.0", metric: "gpu.mem.used", value: 30781440, unit: "bytes", source: "sysfs", time_ms: 1 },
				{ device: "pci:0000:79:00.0", metric: "gpu.mem.total", value: 74568015872, unit: "bytes", source: "sysfs", time_ms: 1 },
				{ device: "pci:0000:79:00.0", metric: "gpu.util", value: 0, unit: "percent", source: "sysfs", time_ms: 1 },
				{ device: "pci:0000:01:00.0", metric: "gpu.mem.used", value: 27929870336, unit: "bytes", source: "nvidia-smi", time_ms: 1 },
				{ device: "pci:0000:01:00.0", metric: "gpu.mem.total", value: 34190917632, unit: "bytes", source: "nvidia-smi", time_ms: 1 },
				{ device: "pci:0000:01:00.0", metric: "gpu.util", value: 64, unit: "percent", source: "nvidia-smi", time_ms: 1 },
				{ device: "pci:0000:01:00.0", metric: "gpu.temp", value: 58, unit: "celsius", source: "nvidia-smi", time_ms: 1 },
				{ device: "pci:0000:01:00.0", metric: "gpu.power", value: 210, unit: "watts", source: "nvidia-smi", time_ms: 1 },
			],
		};

		const gpu = selectComputeSnapshotGpus(snapshot);
		expect(gpu).toBeDefined();
		expect(gpu?.count).toBe(1);
		expect(gpu?.label).toBe("RTX 5090 D");
		expect(formatGiB(gpu?.used)).toBe("26.0");
		expect(formatGiB(gpu?.total)).toBe("31.8");
		expect(gpu?.memPercent).toBeCloseTo(81.688, 2);
		expect(gpu?.util).toBe(64);
		expect(gpu?.temp).toBe(58);
		expect(gpu?.power).toBe(210);
	});

	it("merges snapshot system memory with environment CPU utilization", () => {
		const snapshot: PerformanceSnapshot = {
			enabled: true,
			now: 1,
			devices: [{ id: "system", kind: "system", index: 0, name: "system" }],
			metrics: [
				{ device: "system", metric: "mem.total", value: 144841068544, unit: "bytes", source: "sysmon", time_ms: 1 },
				{ device: "system", metric: "mem.used", value: 50803130368, unit: "bytes", source: "sysmon", time_ms: 1 },
				{ device: "system", metric: "load.1m", value: 0.23, unit: "", source: "sysmon", time_ms: 1 },
			],
		};
		const env = {
			host: {
				cpu_util_percent: 12.4,
				mem_total_bytes: 144841068544,
				mem_used_bytes: 50803130368,
				mem_used_percent: 35.07,
				load_1m: 0.23,
			},
			gpus: [
				{
					id: "pci:0000:01:00.0",
					index: 0,
					name: "NVIDIA GeForce RTX 5090 D",
					source: "nvidia-smi",
					mem_used_bytes: 27929870336,
					mem_total_bytes: 34190917632,
					util_percent: 42,
				},
				{
					id: "pci:0000:79:00.0",
					index: 0,
					name: "AMD Granite Ridge [Radeon Graphics]",
					source: "sysfs",
					mem_used_bytes: 30781440,
					mem_total_bytes: 74568015872,
					util_percent: 0,
				},
			],
		} as unknown as EnvironmentResponse;

		const sys = extractSystemTelemetry(snapshot, env);
		expect(formatGiB(sys.used)).toBe("47.3");
		expect(formatGiB(sys.total)).toBe("134.9");
		expect(sys.memPercent).toBeCloseTo(35.075, 2);
		expect(sys.cpu).toBeCloseTo(12.4, 1);
		expect(sys.load1m).toBe(0.23);

		const envGpu = selectComputeEnvGpus(env);
		expect(envGpu?.count).toBe(1);
		expect(envGpu?.label).toBe("RTX 5090 D");
		expect(envGpu?.util).toBe(42);
	});
});
