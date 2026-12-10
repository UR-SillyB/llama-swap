import type { EnvironmentResponse, PerformanceSnapshot } from "./types";

const GIB = 1024 * 1024 * 1024;
const COMPUTE_SOURCES = new Set(["nvidia-smi", "nvml", "rocm-smi", "amd-smi"]);

const DISCRETE_GPU_RE =
  /\b(rtx|gtx|quadro|tesla|a100|h100|h200|l40|b100|b200|titan|radeon\s+rx|radeon\s+pro|instinct|mi\d{2,3}|wx?\d{4}|arc\s+[ab]\d{3}|arc\s+pro|data\s+center\s+gpu)\b/i;

const NON_COMPUTE_GPU_RE =
  /\b(granite\s+ridge|raphael|phoenix|rembrandt|cezanne|renoir|picasso|raven|mendocino|hawk\s+point|strix|krackan|uhd\s+graphics|hd\s+graphics|iris\s+(plus|xe|pro)?|aspeed|matrox|virtio|qxl|vmware|bochs|cirrus|simpledrm|llvmpipe|microsoft\s+basic|integrated)\b/i;

const GENERIC_INTEGRATED_RE =
  /\b(amd\s+radeon(?:\(tm\))?\s+graphics|radeon\s+graphics|intel(?:\(r\))?\s+graphics)\b/i;

export interface ComputeGpuSummary {
  used: number | undefined;
  total: number | undefined;
  memPercent: number | undefined;
  util: number | undefined;
  temp: number | undefined;
  power: number | undefined;
  count: number;
  label: string;
  filteredOutCount: number;
}

export interface SystemMemorySummary {
  used: number | undefined;
  total: number | undefined;
  memPercent: number | undefined;
  cpu: number | undefined;
  load1m: number | undefined;
}

interface RawGpuEntry {
  id: string;
  name: string;
  source: string;
  used?: number;
  total?: number;
  util?: number;
  temp?: number;
  power?: number;
}

export function isNonComputeGpu(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (DISCRETE_GPU_RE.test(trimmed)) return false;
  return NON_COMPUTE_GPU_RE.test(trimmed) || GENERIC_INTEGRATED_RE.test(trimmed);
}

export function shortGpuName(name: string): string {
  return (
    name
      .replace(/^NVIDIA\s+GeForce\s+/i, "")
      .replace(/^NVIDIA\s+/i, "")
      .replace(/^AMD\s+Radeon\s+/i, "Radeon ")
      .trim() || "GPU"
  );
}

export function formatGiB(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return "—";
  return (bytes / GIB).toFixed(1);
}

function pickComputeEntries(entries: RawGpuEntry[]): RawGpuEntry[] {
  if (entries.length === 0) return [];
  const computeTagged = entries.filter((entry) => !isNonComputeGpu(entry.name));
  const dedicatedSource = computeTagged.filter((entry) =>
    COMPUTE_SOURCES.has(entry.source.toLowerCase()),
  );
  if (dedicatedSource.length > 0) return dedicatedSource;
  if (computeTagged.length > 0) return computeTagged;
  return entries;
}

function summarizeEntries(entries: RawGpuEntry[]): ComputeGpuSummary | undefined {
  const selected = pickComputeEntries(entries);
  if (selected.length === 0) return undefined;

  let used = 0;
  let hasUsed = false;
  let total = 0;
  let utilSum = 0;
  let utilCount = 0;
  let temp: number | undefined;
  let power = 0;
  let hasPower = false;

  for (const gpu of selected) {
    if (gpu.used !== undefined) {
      used += gpu.used;
      hasUsed = true;
    }
    if (gpu.total !== undefined) total += gpu.total;
    if (gpu.util !== undefined) {
      utilSum += gpu.util;
      utilCount++;
    }
    if (gpu.temp !== undefined && (temp === undefined || gpu.temp > temp)) temp = gpu.temp;
    if (gpu.power !== undefined) {
      power += gpu.power;
      hasPower = true;
    }
  }

  if (total <= 0) return undefined;

  const memPercent = hasUsed ? Math.min(100, Math.max(0, (used / total) * 100)) : undefined;
  const label =
    selected.length === 1 ? shortGpuName(selected[0].name) : `${selected.length} 张计算卡`;

  return {
    used: hasUsed ? used : undefined,
    total,
    memPercent,
    util: utilCount > 0 ? utilSum / utilCount : undefined,
    temp,
    power: hasPower ? power : undefined,
    count: selected.length,
    label,
    filteredOutCount: Math.max(0, entries.length - selected.length),
  };
}

export function selectComputeSnapshotGpus(
  snapshot: PerformanceSnapshot | null | undefined,
): ComputeGpuSummary | undefined {
  if (!snapshot?.enabled) return undefined;
  const devices = snapshot.devices.filter((device) => device.kind === "gpu");
  if (devices.length === 0) return undefined;

  const entries: RawGpuEntry[] = devices.map((device) => {
    const metrics = snapshot.metrics.filter((metric) => metric.device === device.id);
    const read = (name: string) => metrics.find((metric) => metric.metric === name)?.value;
    const source =
      metrics.find((metric) => metric.metric === "gpu.mem.total")?.source ??
      metrics[0]?.source ??
      "";
    return {
      id: device.id,
      name: device.name,
      source,
      used: read("gpu.mem.used"),
      total: read("gpu.mem.total"),
      util: read("gpu.util"),
      temp: read("gpu.temp") ?? read("gpu.mem.temp"),
      power: read("gpu.power"),
    };
  });

  return summarizeEntries(entries);
}

export function selectComputeEnvGpus(
  env: EnvironmentResponse | null | undefined,
): ComputeGpuSummary | undefined {
  if (!env?.gpus?.length) return undefined;
  const entries: RawGpuEntry[] = env.gpus.map((gpu) => ({
    id: gpu.id,
    name: gpu.name,
    source: gpu.source ?? "",
    used: gpu.mem_used_bytes,
    total: gpu.mem_total_bytes,
    util: gpu.util_percent,
    temp: gpu.temp_celsius,
    power: gpu.power_watts,
  }));
  return summarizeEntries(entries);
}

export function extractSystemTelemetry(
  snapshot: PerformanceSnapshot | null | undefined,
  env: EnvironmentResponse | null | undefined,
): SystemMemorySummary {
  let used: number | undefined;
  let total: number | undefined;
  let cpu: number | undefined;
  let load1m: number | undefined;

  if (snapshot?.enabled) {
    const system = snapshot.devices.find((device) => device.kind === "system");
    if (system) {
      const metrics = snapshot.metrics.filter((metric) => metric.device === system.id);
      const read = (name: string) => metrics.find((metric) => metric.metric === name)?.value;
      used = read("mem.used");
      total = read("mem.total");
      cpu = read("cpu.util");
      load1m = read("load.1m");
    }
    if (cpu === undefined) {
      const coreUtils = snapshot.metrics
        .filter((metric) => metric.device.startsWith("cpu:") && metric.metric === "cpu.util")
        .map((metric) => metric.value);
      if (coreUtils.length > 0) {
        cpu = coreUtils.reduce((acc, v) => acc + v, 0) / coreUtils.length;
      }
    }
  }

  const host = env?.host;
  if (used === undefined) used = host?.mem_used_bytes;
  if (total === undefined) total = host?.mem_total_bytes;
  if (cpu === undefined) cpu = host?.cpu_util_percent;
  if (load1m === undefined) load1m = host?.load_1m;

  const memPercent =
    used !== undefined && total !== undefined && total > 0
      ? Math.min(100, Math.max(0, (used / total) * 100))
      : host?.mem_used_percent;

  return { used, total, memPercent, cpu, load1m };
}
