import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, RefreshCw, Search, Stethoscope } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn, formatClock, formatCompact, formatDurationMs } from "@/lib/format";
import { usePlatformStore } from "@/stores/platform";
import type { ActivityInspectReport, ActivityPage } from "@/lib/types";
import { CaptureModal } from "./CaptureModal";
import { EmptyState, GhostButton, Segmented, StatusPill, Th } from "./opsUi";

type StatusFilter = "all" | "2xx" | "error";

const STATUS_OPTIONS: Array<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "2xx", label: "2xx" },
  { key: "error", label: "错误" },
];

export function ActivityTab() {
  const models = usePlatformStore((s) => s.models);
  const activityRevision = usePlatformStore((s) => s.activityRevision);

  const [page, setPage] = useState(1);
  const [model, setModel] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<ActivityPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [captureId, setCaptureId] = useState<string | null>(null);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspect, setInspect] = useState<ActivityInspectReport | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let dead = false;
    setLoading(true);
    setError(null);
    void swapApi
      .getActivity({
        page,
        limit: 25,
        model: model || undefined,
        status: status === "all" ? undefined : status,
        q: search.trim() || undefined,
      })
      .then((d) => {
        if (dead) return;
        setData(d);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (dead) return;
        setError(err.message);
        setLoading(false);
      });
    return () => {
      dead = true;
    };
  }, [page, model, status, search, activityRevision, reloadTick]);

  useEffect(() => {
    if (!inspectOpen || inspect) return;
    let dead = false;
    void swapApi.getActivityInspect({}).then((d) => !dead && setInspect(d)).catch(() => {});
    return () => {
      dead = true;
    };
  }, [inspectOpen, inspect]);

  const modelOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const m of models) ids.add(m.id);
    for (const e of data?.data ?? []) if (e.model) ids.add(e.model);
    return [...ids].sort();
  }, [models, data]);

  const exportJson = () => {
    const params = new URLSearchParams();
    if (model) params.set("model", model);
    if (status !== "all") params.set("status", status);
    if (search.trim()) params.set("q", search.trim());
    params.set("format", "json");
    window.open(`/api/metrics/activity/export?${params}`, "_blank");
  };

  const totalPages = data?.total_pages ?? 1;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={model}
          onChange={(e) => {
            setModel(e.target.value);
            setPage(1);
          }}
          className="h-8 rounded-lg border border-border bg-card px-2 text-xs outline-none transition-colors focus:border-ring cursor-pointer"
        >
          <option value="">全部模型</option>
          {modelOptions.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
        <Segmented
          options={STATUS_OPTIONS}
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        />
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-placeholder" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="搜索路径 / 模型 / 错误信息…"
            className="h-8 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-xs outline-none transition-colors placeholder:text-placeholder focus:border-ring"
          />
        </div>
        <GhostButton onClick={() => setReloadTick((v) => v + 1)}>
          <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} /> 刷新
        </GhostButton>
        <GhostButton onClick={exportJson} title="导出当前筛选结果为 JSON">
          <Download className="h-3 w-3" /> JSON 导出
        </GhostButton>
      </div>

      <div className="rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => setInspectOpen((v) => !v)}
          className="flex w-full items-center gap-2 px-4 py-2.5 text-xs font-medium transition-colors hover:bg-accent/40 cursor-pointer"
        >
          <Stethoscope className="h-3.5 w-3.5 text-info" />
          故障诊断摘要
          {inspect && inspect.error_requests > 0 ? (
            <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-[10px] text-destructive-fg tabular-nums">
              {inspect.error_requests} 条错误
            </span>
          ) : null}
          <ChevronRight className={cn("ml-auto h-3.5 w-3.5 text-subtle-foreground transition-transform", inspectOpen && "rotate-90")} />
        </button>
        {inspectOpen && (
          <div className="border-t border-border px-4 py-3">
            {!inspect ? (
              <div className="text-xs text-subtle-foreground">正在分析历史请求…</div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                    高频错误（共 {formatCompact(inspect.total_requests)} 条请求 · 错误率 {inspect.error_rate_percent.toFixed(1)}%）
                  </div>
                  {inspect.top_errors.length === 0 ? (
                    <div className="text-xs text-subtle-foreground">暂无错误记录</div>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {inspect.top_errors.slice(0, 5).map((e, i) => (
                        <li key={i} className="rounded-md bg-surface-sunken px-2 py-1.5 text-[11px]">
                          <div className="break-words text-destructive-fg">{e.error_msg}</div>
                          <div className="mt-0.5 text-subtle-foreground tabular-nums">
                            {e.model ?? "—"} · {e.count} 次 · {formatClock(e.last_seen)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                    慢请求样本（阈值 {inspect.slow_duration_ms}ms / {inspect.slow_tps} tok/s · {inspect.slow_requests} 条）
                  </div>
                  {inspect.slow_samples.length === 0 ? (
                    <div className="text-xs text-subtle-foreground">暂无慢请求</div>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {inspect.slow_samples.slice(0, 5).map((s) => (
                        <li key={s.id} className="rounded-md bg-surface-sunken px-2 py-1.5 text-[11px] tabular-nums">
                          <span className="font-medium">{s.model || "—"}</span>
                          <span className="ml-2 text-muted-foreground">
                            {formatDurationMs(s.duration_ms)} · {s.tokens?.tokens_per_second?.toFixed(1) ?? "—"} tok/s
                          </span>
                          <span className="ml-2 text-subtle-foreground">{formatClock(s.timestamp)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-card">
        {error ? (
          <div className="p-4">
            <EmptyState>加载失败：{error}</EmptyState>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-xs">
              <thead>
                <tr className="border-b border-border text-subtle-foreground">
                  <Th className="px-4">时间</Th>
                  <Th>模型</Th>
                  <Th>路径</Th>
                  <Th>状态</Th>
                  <Th className="text-right">输入 / 输出 / 缓存</Th>
                  <Th className="text-right">TTFT</Th>
                  <Th className="text-right">Prefill</Th>
                  <Th className="text-right">生成速度</Th>
                  <Th className="text-right">耗时</Th>
                  <Th className="px-4 text-right">抓包</Th>
                </tr>
              </thead>
              <tbody>
                {data?.data.length ? (
                  data.data.map((e) => (
                    <tr key={e.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-accent/40">
                      <td className="px-4 py-2 tabular-nums text-muted-foreground whitespace-nowrap">{formatClock(e.timestamp)}</td>
                      <td className="max-w-[140px] truncate px-2 py-2 font-medium" title={e.model}>
                        {e.model || "—"}
                      </td>
                      <td className="max-w-[220px] truncate px-2 py-2 text-muted-foreground" title={e.req_path}>
                        {e.req_path}
                      </td>
                      <td className="px-2 py-2">
                        <StatusPill code={e.resp_status_code} />
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground whitespace-nowrap">
                        {formatCompact(e.tokens?.input_tokens)} / {formatCompact(e.tokens?.output_tokens)} /{" "}
                        {formatCompact(e.tokens?.cache_tokens)}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatDurationMs(e.ttft_ms)}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                        {e.tokens?.prompt_per_second ? `${formatCompact(e.tokens.prompt_per_second)}/s` : "—"}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                        {e.tokens?.tokens_per_second ? `${e.tokens.tokens_per_second.toFixed(1)}/s` : "—"}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{formatDurationMs(e.duration_ms)}</td>
                      <td className="px-4 py-2 text-right">
                        {e.has_capture && e.capture_id ? (
                          <GhostButton onClick={() => setCaptureId(e.capture_id!)}>抓包</GhostButton>
                        ) : (
                          <span className="text-[11px] text-subtle-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-subtle-foreground">
                      {loading ? "加载中…" : "没有匹配的请求记录"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          <span className="tabular-nums">
            共 {data?.total ?? 0} 条 · 第 {data?.page ?? page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-1.5">
            <GhostButton disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              <ChevronLeft className="h-3 w-3" /> 上一页
            </GhostButton>
            <GhostButton disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              下一页 <ChevronRight className="h-3 w-3" />
            </GhostButton>
          </div>
        </div>
      </div>

      <CaptureModal captureId={captureId} onClose={() => setCaptureId(null)} />
    </div>
  );
}