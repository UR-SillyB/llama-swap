import { excludeInfrastructureGateways } from "./modelFilter";
import type {
  ActivityInspectReport,
  ActivityPage,
  ActivityStatsData,
  AlertsResponse,
  DoctorReport,
  EnvironmentResponse,
  OpsEvent,
  PeerStatus,
  PerformanceResponse,
  PerformanceSnapshot,
  PerfSeriesResponse,
  ProfileState,
  ReqRespCapture,
  TailcatStatus,
  VersionInfo,
} from "./types";

export const IMAGE_GW = "/upstream/image-gateway";
export const MINERU_GW = "/upstream/mineru-gateway";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const text = await res.text();
      if (text) {
        try {
          const parsed = JSON.parse(text);
          msg = parsed?.error?.message || parsed?.detail || parsed?.error || text;
        } catch {
          msg = text.slice(0, 300);
        }
      }
    } catch {
      // ignore body read errors
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const swapApi = {
  getVersion: () => fetchJson<VersionInfo>("/api/version"),
  getV1Models: async () => {
    const response = await fetchJson<{ data: Array<Record<string, unknown>> }>("/v1/models");
    return { ...response, data: excludeInfrastructureGateways(response.data) };
  },
  getEnvironment: () => fetchJson<EnvironmentResponse>("/api/environment"),
  getPerfSnapshot: () => fetchJson<PerformanceSnapshot>("/api/performance/snapshot"),
  getPerfWindow: (after?: number) =>
    fetchJson<PerformanceResponse>(after ? `/api/performance?after=${after}` : "/api/performance"),
  getPerfSeries: (params: { metric?: string; hours?: number; os?: string; device?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.metric) q.set("metric", params.metric);
    if (params.hours) q.set("hours", String(params.hours));
    if (params.os) q.set("os", params.os);
    if (params.device) q.set("device", params.device);
    return fetchJson<PerfSeriesResponse>(`/api/performance/series?${q}`);
  },
  getActivity: (params: Record<string, string | number | boolean | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") q.set(k, String(v));
    }
    return fetchJson<ActivityPage>(`/api/metrics/activity${q.size ? `?${q}` : ""}`);
  },
  getActivityStats: (params: Record<string, string | number | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") q.set(k, String(v));
    }
    return fetchJson<ActivityStatsData>(`/api/metrics/stats${q.size ? `?${q}` : ""}`);
  },
  getActivityInspect: (params: Record<string, string | number | undefined> = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") q.set(k, String(v));
    }
    return fetchJson<ActivityInspectReport>(`/api/metrics/inspect${q.size ? `?${q}` : ""}`);
  },
  getCapture: (id: string) => fetchJson<ReqRespCapture>(`/api/captures/${encodeURIComponent(id)}`),
  getAlerts: () => fetchJson<AlertsResponse>("/api/alerts"),
  getOpsEvents: (limit = 100) => fetchJson<{ events: OpsEvent[] }>(`/api/events/history?limit=${limit}`),
  getDoctor: () => fetchJson<DoctorReport>("/api/doctor"),
  getProfiles: () => fetchJson<ProfileState>("/api/profiles"),
  setActiveProfile: (profile: string | null) =>
    fetchJson<ProfileState>("/api/profiles/active", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: profile ?? "" }),
    }),
  getPeers: async () => {
    const response = await fetchJson<PeerStatus[] | { peers?: PeerStatus[] }>("/api/peers");
    return { peers: Array.isArray(response) ? response : (response.peers ?? []) };
  },
  refreshPeer: (peerID: string) =>
    fetchJson<unknown>(`/api/peers/${encodeURIComponent(peerID)}/refresh`, { method: "POST" }),
  getTailcat: () => fetchJson<TailcatStatus>("/api/tailcat"),
  loadModel: async (id: string) => {
    const res = await fetch(`/upstream/${encodeURIComponent(id)}/?_=${Date.now()}`, { method: "GET" });
    if (!res.ok && res.status >= 500) throw new Error(`加载失败 (${res.status})`);
  },
  unloadModel: async (id: string) => {
    const res = await fetch(`/api/models/unload/${encodeURIComponent(id)}`, { method: "POST" });
    if (!res.ok) throw new Error(`卸载 ${id} 失败 (${res.status})`);
  },
  unloadAll: async () => {
    const res = await fetch("/api/models/unload", { method: "POST" });
    if (!res.ok) throw new Error(`卸载全部模型失败 (${res.status})`);
  },
  pinModel: async (id: string, pinned: boolean) => {
    const res = await fetch(`/api/models/pin/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned }),
    });
    if (!res.ok) throw new Error(`切换锁定状态失败 (${res.status})`);
  },
  resetModelBreaker: async (id: string) => {
    const res = await fetch(`/api/models/reset/${encodeURIComponent(id)}`, { method: "POST" });
    if (!res.ok) throw new Error(`重置熔断失败 (${res.status})`);
  },
  cancelInflight: async (id: string) => {
    const res = await fetch(`/api/inflight/${encodeURIComponent(id)}/cancel`, { method: "POST" });
    if (!res.ok) throw new Error(`取消请求失败 (${res.status})`);
  },
  setPaused: async (paused: boolean) => {
    const res = await fetch(`/api/models/${paused ? "pause" : "resume"}`, { method: "POST" });
    if (!res.ok) throw new Error(`操作失败 (${res.status})`);
  },
};

export const studioApi = {
  baseUrl: IMAGE_GW,
  fileUrl: (rel: string, preview = false, width = 640) => {
    const clean = rel.replace(/^\/+/, "");
    const encoded = clean.split("/").map(encodeURIComponent).join("/");
    return `${IMAGE_GW}/files/${encoded}${preview ? `?preview=1&w=${width}` : ""}`;
  },
  getStatus: () => fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/status`),
  getCatalog: () => fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/catalog`),
  getPromptTemplates: () => fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/prompt-templates`),
  getWorkflowGuides: () => fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/workflow-guides`),
  getWorkflowPacks: () => fetchJson<{ packs: Array<Record<string, unknown>> }>(`${IMAGE_GW}/api/workflow-packs`),
  checkWorkflowPack: (packId: string) =>
    fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/workflow-packs/${encodeURIComponent(packId)}/check`),
  getWorkflowDeps: (mode: string) =>
    fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/workflow-dependencies/${encodeURIComponent(mode)}`),
  getHistory: (limit = 120) =>
    fetchJson<{ items: Array<Record<string, unknown>>; total?: number }>(`${IMAGE_GW}/api/history?limit=${limit}`),
  deleteHistoryBatch: (rels: string[]) =>
    fetchJson<{ deleted?: string[]; failed?: Array<{ rel: string; detail: string }>; count?: number }>(`${IMAGE_GW}/api/history/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rels }),
    }),
  deleteHistoryItem: (rel: string) => {
    const clean = rel.replace(/^\/+/, "");
    const encoded = clean.split("/").map(encodeURIComponent).join("/");
    return fetchJson<{ deleted?: string[]; count?: number }>(`${IMAGE_GW}/api/history/${encoded}`, {
      method: "DELETE",
    });
  },
  getJobs: () => fetchJson<{ jobs: Array<Record<string, unknown>> }>(`${IMAGE_GW}/api/jobs`),
  getJob: (id: string) => fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/jobs/${encodeURIComponent(id)}`),
  optimizePrompt: (form: FormData) =>
    fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/optimize-prompt`, { method: "POST", body: form }),
  submitJob: (endpoint: string, body: FormData | string, isJson = false) =>
    fetchJson<Record<string, unknown>>(`${IMAGE_GW}${endpoint}`, {
      method: "POST",
      headers: isJson ? { "Content-Type": "application/json" } : undefined,
      body,
    }),
  syncOss: (limit = 80) =>
    fetchJson<Record<string, unknown>>(`${IMAGE_GW}/api/oss/sync?limit=${limit}`, { method: "POST" }),
};

export interface MineruStatus {
  gateway: string;
  engine_model: string;
  engine_state: "ready" | "stopped" | "starting" | string;
  oss_enabled: boolean;
  batch: { running_count: number; queued_files: number };
}

export interface MineruSingleItem {
  id: string;
  filename: string;
  size_bytes: number;
  elapsed_ms: number;
  markdown?: string;
  images?: string[];
  download_url: string;
  created_at: string;
}

export interface MineruBatchFile {
  id: string;
  filename: string;
  rel_path?: string;
  size_bytes: number;
  status: "pending" | "running" | "done" | "error" | "cancelled";
  error?: string;
  elapsed_ms?: number;
  markdown_chars?: number;
}

export interface MineruBatchJob {
  id: string;
  name: string;
  status: "pending" | "running" | "paused" | "done" | "error" | "cancelled";
  total_files: number;
  done_files: number;
  failed_files: number;
  created_at: string;
  updated_at?: string;
  formula?: boolean;
  table?: boolean;
  keep_images?: boolean;
  files?: MineruBatchFile[];
}

export const mineruApi = {
  baseUrl: MINERU_GW,
  getStatus: () => fetchJson<MineruStatus>(`${MINERU_GW}/api/status`),
  getSingleHistory: () => fetchJson<{ items: MineruSingleItem[] }>(`${MINERU_GW}/api/single/history`),
  getSingleItem: (id: string) =>
    fetchJson<MineruSingleItem>(`${MINERU_GW}/api/single/history/${encodeURIComponent(id)}`),
  deleteSingleItem: (id: string) =>
    fetchJson<Record<string, unknown>>(`${MINERU_GW}/api/single/history/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  singleDownloadUrl: (id: string) => `${MINERU_GW}/api/single/history/${encodeURIComponent(id)}/download.zip`,
  singleAssetBaseUrl: (id: string) => `${MINERU_GW}/api/single/history/${encodeURIComponent(id)}/assets`,
  listBatchJobs: () => fetchJson<{ jobs: MineruBatchJob[] }>(`${MINERU_GW}/api/batch/jobs`),
  getBatchJob: (id: string) => fetchJson<MineruBatchJob>(`${MINERU_GW}/api/batch/jobs/${encodeURIComponent(id)}`),
  createBatchJob: (form: FormData) =>
    fetchJson<MineruBatchJob>(`${MINERU_GW}/api/batch/jobs`, { method: "POST", body: form }),
  createBatchFromDir: (payload: {
    name: string;
    dir_path: string;
    recursive: boolean;
    formula: boolean;
    table: boolean;
    keep_images: boolean;
  }) =>
    fetchJson<MineruBatchJob>(`${MINERU_GW}/api/batch/jobs/from-dir`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  batchAction: (id: string, action: "pause" | "resume" | "cancel" | "retry-failed") =>
    fetchJson<MineruBatchJob>(`${MINERU_GW}/api/batch/jobs/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
    }),
  deleteBatchJob: (id: string) =>
    fetchJson<Record<string, unknown>>(`${MINERU_GW}/api/batch/jobs/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  parseAllPending: () =>
    fetchJson<{ enqueued: number }>(`${MINERU_GW}/api/batch/parse-all`, { method: "POST" }),
  parseBatchFile: (jobId: string, fileId: string) =>
    fetchJson<MineruBatchJob>(
      `${MINERU_GW}/api/batch/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}/parse`,
      { method: "POST" },
    ),
  deleteBatchFile: (jobId: string, fileId: string) =>
    fetchJson<{ deleted: boolean; job_deleted?: boolean }>(
      `${MINERU_GW}/api/batch/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}`,
      { method: "DELETE" },
    ),
  batchDownloadUrl: (id: string) => `${MINERU_GW}/api/batch/jobs/${encodeURIComponent(id)}/download.zip`,
  batchFileSourceUrl: (jobId: string, fileId: string) =>
    `${MINERU_GW}/api/batch/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}/source`,
  batchFileAssetUrl: (jobId: string, fileId: string) =>
    `${MINERU_GW}/api/batch/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}/assets`,
  getBatchFileMarkdown: async (jobId: string, fileId: string): Promise<{ filename?: string; markdown: string }> => {
    const res = await fetch(
      `${MINERU_GW}/api/batch/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(fileId)}/markdown`,
    );
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const text = await res.text();
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed.markdown === "string") return parsed;
    } catch {}
    return { markdown: text };
  },
};
