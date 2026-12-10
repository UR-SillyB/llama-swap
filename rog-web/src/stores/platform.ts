import { create } from "zustand";
import { swapApi } from "@/lib/api";
import {
  extractSystemTelemetry,
  selectComputeEnvGpus,
  selectComputeSnapshotGpus,
  type ComputeGpuSummary,
  type SystemMemorySummary,
} from "@/lib/gpuFilter";
import { excludeInfrastructureGateways } from "@/lib/modelFilter";
import type {
  AccentTheme,
  AlertsResponse,
  ConnectionState,
  EnvironmentResponse,
  InflightRequestEntry,
  InFlightStats,
  Model,
  PerformanceSnapshot,
  ThemeMode,
  ToastItem,
  VersionInfo,
} from "@/lib/types";

interface PlatformState {
  connectionState: ConnectionState;
  models: Model[];
  inflight: InflightRequestEntry[];
  paused: boolean;
  activityRevision: number;
  snapshot: PerformanceSnapshot | null;
  environment: EnvironmentResponse | null;
  alerts: AlertsResponse | null;
  version: VersionInfo | null;
  gpuSummary: ComputeGpuSummary | undefined;
  sysSummary: SystemMemorySummary;

  // UI state
  themeMode: ThemeMode;
  accentTheme: AccentTheme;
  isDark: boolean;
  siteTitle: string;
  cmdOpen: boolean;
  toasts: ToastItem[];
  logBuffers: { proxy: string; upstream: string; http: string };

  // Actions
  init: () => () => void;
  refreshTelemetry: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => void;
  toggleDark: () => void;
  setAccentTheme: (accent: AccentTheme) => void;
  setSiteTitle: (title: string) => void;
  setCmdOpen: (open: boolean) => void;
  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;
  clearLogs: (source?: "proxy" | "upstream" | "http") => void;
  loadModel: (id: string) => Promise<void>;
  unloadModel: (id: string) => Promise<void>;
  unloadAllModels: () => Promise<void>;
}

const MAX_LOG_CHARS = 180_000;

function readStorage(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function applyThemeToDom(mode: ThemeMode, accent: AccentTheme): boolean {
  const prefersDark =
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.classList.toggle("dark", isDark);
    if (accent === "default") {
      root.removeAttribute("data-accent");
    } else {
      root.setAttribute("data-accent", accent);
    }
  }
  return isDark;
}

const initialMode = readStorage("rog-theme-mode", "system") as ThemeMode;
const initialAccent = readStorage("rog-theme-accent", "default") as AccentTheme;
const initialTitle = readStorage("rog-site-title", "ROG AI 工作站");

let sse: EventSource | null = null;
let reconnectTimer: number | null = null;
let pollTimer: number | null = null;
let initialized = false;

export const usePlatformStore = create<PlatformState>((set, get) => ({
  connectionState: "connecting",
  models: [],
  inflight: [],
  paused: false,
  activityRevision: 0,
  snapshot: null,
  environment: null,
  alerts: null,
  version: null,
  gpuSummary: undefined,
  sysSummary: { used: undefined, total: undefined, memPercent: undefined, cpu: undefined, load1m: undefined },

  themeMode: initialMode,
  accentTheme: initialAccent,
  isDark: applyThemeToDom(initialMode, initialAccent),
  siteTitle: initialTitle,
  cmdOpen: false,
  toasts: [],
  logBuffers: { proxy: "", upstream: "", http: "" },

  setThemeMode: (mode) => {
    try {
      localStorage.setItem("rog-theme-mode", mode);
    } catch {}
    const isDark = applyThemeToDom(mode, get().accentTheme);
    set({ themeMode: mode, isDark });
  },

  toggleDark: () => {
    const next: ThemeMode = get().isDark ? "light" : "dark";
    get().setThemeMode(next);
  },

  setAccentTheme: (accent) => {
    try {
      localStorage.setItem("rog-theme-accent", accent);
    } catch {}
    const isDark = applyThemeToDom(get().themeMode, accent);
    set({ accentTheme: accent, isDark });
  },

  setSiteTitle: (title) => {
    const clean = title.trim() || "ROG AI 工作站";
    try {
      localStorage.setItem("rog-site-title", clean);
    } catch {}
    if (typeof document !== "undefined") document.title = clean;
    set({ siteTitle: clean });
  },

  setCmdOpen: (open) => set({ cmdOpen: open }),

  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...toast, id }] }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  clearLogs: (source) =>
    set((s) => ({
      logBuffers: source
        ? { ...s.logBuffers, [source]: "" }
        : { proxy: "", upstream: "", http: "" },
    })),

  refreshTelemetry: async () => {
    const [snapRes, envRes, alertRes] = await Promise.allSettled([
      swapApi.getPerfSnapshot(),
      swapApi.getEnvironment(),
      swapApi.getAlerts(),
    ]);
    const snapshot = snapRes.status === "fulfilled" ? snapRes.value : get().snapshot;
    const environment = envRes.status === "fulfilled" ? envRes.value : get().environment;
    const alerts = alertRes.status === "fulfilled" ? alertRes.value : get().alerts;
    const gpuSummary = selectComputeSnapshotGpus(snapshot) ?? selectComputeEnvGpus(environment);
    const sysSummary = extractSystemTelemetry(snapshot, environment);
    set({ snapshot, environment, alerts, gpuSummary, sysSummary });
  },

  loadModel: async (id) => {
    get().pushToast({ type: "info", title: `正在唤醒模型`, description: id });
    try {
      await swapApi.loadModel(id);
      get().pushToast({ type: "success", title: `已触发加载`, description: id });
      void get().refreshTelemetry();
    } catch (err) {
      get().pushToast({ type: "error", title: `加载 ${id} 失败`, description: (err as Error).message });
    }
  },

  unloadModel: async (id) => {
    try {
      await swapApi.unloadModel(id);
      get().pushToast({ type: "success", title: `已释放模型显存`, description: id });
      void get().refreshTelemetry();
    } catch (err) {
      get().pushToast({ type: "error", title: `卸载 ${id} 失败`, description: (err as Error).message });
    }
  },

  unloadAllModels: async () => {
    try {
      await swapApi.unloadAll();
      get().pushToast({ type: "success", title: `已卸载全部活跃模型` });
      void get().refreshTelemetry();
    } catch (err) {
      get().pushToast({ type: "error", title: `全部卸载失败`, description: (err as Error).message });
    }
  },

  init: () => {
    if (initialized) return () => {};
    initialized = true;

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void get().refreshTelemetry();
      }
    };

    const connectSSE = () => {
      if (sse) {
        sse.close();
        sse = null;
      }
      set({ connectionState: "connecting" });
      sse = new EventSource("/api/events");

      sse.onopen = () => {
        set({ connectionState: "connected" });
      };

      sse.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { type: string; data: string };
          if (msg.type === "modelStatus") {
            const raw = JSON.parse(msg.data) as Model[];
            const now = Date.now();
            const models = excludeInfrastructureGateways(raw).map((m) => ({
              ...m,
              readyAt: m.state === "ready" && m.uptimeMs ? now - m.uptimeMs : undefined,
            }));
            set({ models });
          } else if (msg.type === "inflight") {
            const payload = JSON.parse(msg.data) as InFlightStats;
            const now = Date.now();
            if (payload.operation === "snapshot") {
              set({
                inflight: (payload.requests ?? []).map((r) => ({ ...r, client_received_at_ms: now })),
              });
            } else if (payload.operation === "upsert" && payload.request) {
              const req = { ...payload.request, client_received_at_ms: now };
              set((s) => {
                const idx = s.inflight.findIndex((r) => r.id === req.id);
                if (idx >= 0) {
                  const next = [...s.inflight];
                  next[idx] = req;
                  return { inflight: next };
                }
                return { inflight: [req, ...s.inflight] };
              });
            } else if (payload.operation === "remove" && payload.id) {
              set((s) => ({ inflight: s.inflight.filter((r) => r.id !== payload.id) }));
            }
          } else if (msg.type === "activity") {
            set((s) => ({ activityRevision: s.activityRevision + 1 }));
          } else if (msg.type === "pauseChanged") {
            const p = JSON.parse(msg.data) as { paused?: boolean };
            set({ paused: Boolean(p.paused) });
          } else if (msg.type === "logData") {
            const log = JSON.parse(msg.data) as { source: "proxy" | "upstream" | "http"; data: string };
            if (log.source && log.data) {
              set((s) => {
                const cur = (s.logBuffers[log.source] ?? "") + log.data;
                const trimmed = cur.length > MAX_LOG_CHARS ? cur.slice(cur.length - MAX_LOG_CHARS) : cur;
                return { logBuffers: { ...s.logBuffers, [log.source]: trimmed } };
              });
            }
          }
        } catch {
          // ignore malformed event chunk
        }
      };

      sse.onerror = () => {
        sse?.close();
        sse = null;
        set({ connectionState: "disconnected" });
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(connectSSE, 3000);
      };
    };

    connectSSE();
    void get().refreshTelemetry();
    void swapApi.getVersion().then((v) => set({ version: v })).catch(() => {});

    pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void get().refreshTelemetry();
      }
    }, 5000);

    document.addEventListener("visibilitychange", handleVisibility);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      if (get().themeMode === "system") {
        set({ isDark: applyThemeToDom("system", get().accentTheme) });
      }
    };
    media.addEventListener("change", onMediaChange);

    return () => {
      initialized = false;
      sse?.close();
      sse = null;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pollTimer) window.clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      media.removeEventListener("change", onMediaChange);
    };
  },
}));
