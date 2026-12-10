import { useCallback, useEffect, useMemo, useState } from "react";
import { Lock, Network, Pause, Play, RefreshCw, Search, ShieldAlert, Unlock } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn } from "@/lib/format";
import { usePlatformStore } from "@/stores/platform";
import type { Model, PeerStatus, ProfileState } from "@/lib/types";
import { EmptyState, GhostButton, ProgressBar, Segmented, StateBadge, Th } from "./opsUi";
import { ModelDetailDrawer } from "./ModelDetailDrawer";

type StatusFilter = "all" | "running" | "stopped" | "hidden";

const FILTER_OPTIONS: Array<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "running", label: "运行中" },
  { key: "stopped", label: "已停止" },
  { key: "hidden", label: "隐藏模型" },
];

export function ModelsTab() {
  const models = usePlatformStore((s) => s.models);
  const paused = usePlatformStore((s) => s.paused);
  const loadModel = usePlatformStore((s) => s.loadModel);
  const unloadModel = usePlatformStore((s) => s.unloadModel);
  const unloadAllModels = usePlatformStore((s) => s.unloadAllModels);
  const pushToast = usePlatformStore((s) => s.pushToast);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [profileState, setProfileState] = useState<ProfileState | null>(null);
  const [peers, setPeers] = useState<PeerStatus[]>([]);
  const [usageMap, setUsageMap] = useState<Record<string, number>>({});
  const [refreshingPeer, setRefreshingPeer] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const loadMeta = useCallback(async () => {
    const [profiles, peerRes, inspectRes] = await Promise.allSettled([
      swapApi.getProfiles(),
      swapApi.getPeers(),
      swapApi.getActivityInspect(),
    ]);
    if (profiles.status === "fulfilled") setProfileState(profiles.value);
    if (peerRes.status === "fulfilled") setPeers(peerRes.value.peers);
    if (inspectRes.status === "fulfilled") {
      const next: Record<string, number> = {};
      for (const s of inspectRes.value.model_summaries ?? []) {
        next[s.model] = s.requests;
      }
      setUsageMap(next);
    }
  }, []);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = models.filter((m) => {
      if (q && !`${m.id} ${m.name} ${m.description}`.toLowerCase().includes(q)) return false;
      if (filter === "hidden") return m.unlisted;
      if (m.unlisted) return false;
      if (filter === "running") return m.state === "ready" || m.state === "starting" || m.state === "stopping";
      if (filter === "stopped") return m.state === "stopped" || m.state === "shutdown";
      return true;
    });
    const isRunning = (m: Model) => m.state === "ready" || m.state === "starting";
    return [...list].sort((a, b) => {
      const ra = isRunning(a) ? 1 : 0;
      const rb = isRunning(b) ? 1 : 0;
      if (ra !== rb) return rb - ra;
      const ua = usageMap[a.id] ?? 0;
      const ub = usageMap[b.id] ?? 0;
      if (ua !== ub) return ub - ua;
      const ca = a.cold_loads ?? 0;
      const cb = b.cold_loads ?? 0;
      if (ca !== cb) return cb - ca;
      return a.id.localeCompare(b.id);
    });
  }, [models, search, filter, usageMap]);

  const switchProfile = async (id: string | null) => {
    try {
      setProfileState(await swapApi.setActiveProfile(id));
      pushToast({ type: "success", title: id ? `已切换配置「${id}」` : "已恢复默认配置" });
    } catch (err) {
      pushToast({ type: "error", title: "切换配置失败", description: (err as Error).message });
    }
  };

  const refreshPeerCatalog = async (peerID: string) => {
    setRefreshingPeer(peerID);
    try {
      await swapApi.refreshPeer(peerID);
      const res = await swapApi.getPeers();
      setPeers(res.peers);
      pushToast({ type: "success", title: `已刷新 Peer 目录`, description: peerID });
    } catch (err) {
      pushToast({ type: "error", title: `刷新 ${peerID} 失败`, description: (err as Error).message });
    } finally {
      setRefreshingPeer(null);
    }
  };

  const togglePause = async () => {
    try {
      await swapApi.setPaused(!paused);
    } catch (err) {
      pushToast({ type: "error", title: paused ? "恢复代理失败" : "暂停代理失败", description: (err as Error).message });
    }
  };

  const togglePin = async (m: Model) => {
    try {
      await swapApi.pinModel(m.id, !m.pinned);
    } catch (err) {
      pushToast({ type: "error", title: "切换锁定状态失败", description: (err as Error).message });
    }
  };

  const resetBreaker = async (m: Model) => {
    try {
      await swapApi.resetModelBreaker(m.id);
      pushToast({ type: "success", title: "已重置熔断", description: m.id });
    } catch (err) {
      pushToast({ type: "error", title: "重置熔断失败", description: (err as Error).message });
    }
  };

  const detailModel = detailId ? (models.find((m) => m.id === detailId) ?? null) : null;
  const runningCount = models.filter((m) => m.state === "ready" || m.state === "starting").length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-placeholder" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索模型 ID / 名称…"
            className="h-8 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-xs outline-none transition-colors placeholder:text-placeholder focus:border-ring"
          />
        </div>
        <Segmented options={FILTER_OPTIONS} value={filter} onChange={setFilter} />
        <GhostButton danger onClick={() => void unloadAllModels()} disabled={runningCount === 0}>
          全部卸载
        </GhostButton>
        <GhostButton onClick={() => void togglePause()} danger={paused}>
          {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          {paused ? "恢复代理" : "暂停代理"}
        </GhostButton>
      </div>

      {(profileState?.profiles.length || peers.length > 0) && (
        <div className="flex flex-col gap-2">
          {profileState?.profiles.length ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2">
              <span className="mr-1 text-[11px] text-subtle-foreground">配置档</span>
              <button
                type="button"
                onClick={() => void switchProfile(null)}
                className={cn(
                  "rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer",
                  profileState.active === null
                    ? "border-primary bg-primary/10 text-link"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                默认
              </button>
              {profileState.profiles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.description || p.id}
                  onClick={() => void switchProfile(p.id)}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer",
                    profileState.active === p.id
                      ? "border-primary bg-primary/10 text-link"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.id}
                </button>
              ))}
            </div>
          ) : null}
          {peers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] text-subtle-foreground">
                <Network className="h-3 w-3" /> Peers
              </span>
              {peers.map((p) => (
                <span key={p.id} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-[11px]">
                  <span className="font-medium">{p.id}</span>
                  <span className="text-subtle-foreground tabular-nums">
                    {p.models} 模型
                    {p.catalog ? ` · 可用 ${p.catalog.available}` : ""}
                  </span>
                  {p.catalog?.source ? (
                    <span className={cn("rounded px-1 text-[10px]", p.catalog.source === "live" ? "bg-success/10 text-success-fg" : "bg-muted text-muted-foreground")}>
                      {p.catalog.source}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void refreshPeerCatalog(p.id)}
                    disabled={refreshingPeer === p.id}
                    className="text-muted-foreground transition-colors hover:text-link disabled:opacity-40 cursor-pointer"
                    title="刷新目录"
                  >
                    <RefreshCw className={cn("h-3 w-3", refreshingPeer === p.id && "animate-spin")} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">
            模型列表 <span className="ml-1 text-xs font-normal text-subtle-foreground tabular-nums">{filtered.length}</span>
          </h2>
          {paused ? <span className="rounded-md bg-warning/10 px-1.5 py-0.5 text-[11px] text-warning-fg">代理已暂停</span> : null}
        </div>
        {filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState>没有匹配的模型</EmptyState>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-xs">
              <thead>
                <tr className="border-b border-border text-subtle-foreground">
                  <Th className="px-4">模型</Th>
                  <Th>状态</Th>
                  <Th className="text-right">端口</Th>
                  <Th className="text-right">TTL</Th>
                  <Th className="text-right">冷加载</Th>
                  <Th className="text-right">最近 tok/s</Th>
                  <Th className="px-4 text-right">操作</Th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((m) => {
                  const breakerActive = m.breaker_until ? Date.parse(m.breaker_until) > Date.now() : false;
                  const active = m.state === "ready" || m.state === "starting";
                  return (
                    <tr key={m.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-accent/40">
                      <td className="max-w-[220px] px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {m.pinned ? <Lock className="h-3 w-3 shrink-0 text-warning" /> : null}
                          <span className="truncate font-medium" title={m.name || m.id}>
                            {m.name || m.id}
                          </span>
                          {m.unlisted ? (
                            <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-subtle-foreground">隐藏</span>
                          ) : null}
                        </div>
                        <div className="truncate text-[11px] text-subtle-foreground">{m.id}</div>
                      </td>
                      <td className="px-2 py-2.5">
                        <StateBadge model={m} />
                        {m.state === "starting" && m.loadingProgress !== undefined ? (
                          <div className="mt-1 w-24">
                            <ProgressBar pct={m.loadingProgress * 100} tone="bg-info" className="h-1" />
                          </div>
                        ) : null}
                        {breakerActive ? (
                          <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-destructive-fg">
                            <ShieldAlert className="h-3 w-3" /> 熔断中
                          </div>
                        ) : null}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">{m.port ?? "—"}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">{m.ttl ? `${m.ttl}s` : "—"}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">{m.cold_loads ?? 0}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-muted-foreground">
                        {m.last_tps ? m.last_tps.toFixed(1) : "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-1.5">
                          {active ? (
                            <GhostButton danger onClick={() => void unloadModel(m.id)}>
                              卸载
                            </GhostButton>
                          ) : (
                            <GhostButton disabled={m.state === "stopping"} onClick={() => void loadModel(m.id)}>
                              唤醒
                            </GhostButton>
                          )}
                          <GhostButton onClick={() => void togglePin(m)} title={m.pinned ? "取消锁定" : "锁定"}>
                            {m.pinned ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                            {m.pinned ? "取消锁定" : "锁定"}
                          </GhostButton>
                          {breakerActive ? (
                            <GhostButton onClick={() => void resetBreaker(m)} title="重置熔断">
                              重置熔断
                            </GhostButton>
                          ) : null}
                          <GhostButton onClick={() => setDetailId(m.id)}>详情</GhostButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ModelDetailDrawer model={detailModel} onClose={() => setDetailId(null)} />
    </div>
  );
}