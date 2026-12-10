import { X } from "lucide-react";
import { formatDurationMs, formatRelativeTime } from "@/lib/format";
import type { Model } from "@/lib/types";
import { StateBadge } from "./opsUi";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2 text-xs last:border-0">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right break-all tabular-nums">{children}</span>
    </div>
  );
}

export function ModelDetailDrawer({ model, onClose }: { model: Model | null; onClose: () => void }) {
  if (!model) return null;
  const caps = Object.entries(model.capabilities ?? {})
    .filter(([, v]) => v)
    .map(([k]) => k);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-[400px] flex-col border-l border-border bg-card shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{model.name || model.id}</div>
            <div className="mt-1 flex items-center gap-2">
              <StateBadge model={model} />
              <span className="truncate text-[11px] text-subtle-foreground">{model.id}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border p-1.5 text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
            title="关闭"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-2">
          {model.description ? <p className="pb-2 text-xs text-muted-foreground">{model.description}</p> : null}
          <Row label="状态">{model.state}</Row>
          <Row label="Peer">{model.peerID || "local"}</Row>
          <Row label="端口">{model.port ?? "—"}</Row>
          <Row label="锁定">{model.pinned ? "已锁定（不参与自动卸载）" : "未锁定"}</Row>
          <Row label="TTL">{model.ttl ? `${model.ttl}s 自动卸载` : "—"}</Row>
          <Row label="空闲时长">{model.idle_ms ? formatDurationMs(model.idle_ms) : "—"}</Row>
          <Row label="上下文">{model.context_length ? model.context_length.toLocaleString() : "—"}</Row>
          <Row label="冷加载次数">{model.cold_loads ?? 0}</Row>
          <Row label="最近加载耗时">{model.last_load_ms ? formatDurationMs(model.last_load_ms) : "—"}</Row>
          <Row label="10 分钟崩溃">{model.crashes_10m ?? 0}</Row>
          <Row label="最近解码速度">{model.last_tps ? `${model.last_tps.toFixed(1)} tok/s` : "—"}</Row>
          <Row label="最近 Prefill">{model.last_prompt_tps ? `${model.last_prompt_tps.toFixed(1)} tok/s` : "—"}</Row>
          <Row label="就绪时间">{model.readyAt ? formatRelativeTime(model.readyAt) : "—"}</Row>
          {model.readySince ? <Row label="ReadySince">{model.readySince}</Row> : null}
          {model.strategy ? <Row label="调度策略">{model.strategy}</Row> : null}
          {model.targets?.length ? <Row label="目标">{model.targets.join(", ")}</Row> : null}
          {model.aliases?.length ? <Row label="别名">{model.aliases.join(", ")}</Row> : null}
          {model.breaker_until ? (
            <Row label="熔断截止">
              <span className="text-destructive-fg">{formatRelativeTime(model.breaker_until)}</span>
            </Row>
          ) : null}
          {model.start_error ? (
            <Row label="启动错误">
              <span className="text-destructive-fg">{model.start_error}</span>
            </Row>
          ) : null}
          {model.state === "starting" && model.loadingMessage ? (
            <Row label="加载信息">{model.loadingMessage}</Row>
          ) : null}

          {caps.length > 0 && (
            <div className="py-2 text-xs">
              <div className="mb-1.5 text-muted-foreground">能力</div>
              <div className="flex flex-wrap gap-1.5">
                {caps.map((c) => (
                  <span key={c} className="rounded-md bg-info/10 px-1.5 py-0.5 text-[11px] text-info-fg">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          )}
          {model.modalities ? (
            <div className="py-2 text-xs">
              <div className="mb-1.5 text-muted-foreground">模态</div>
              <div className="flex flex-wrap gap-1.5">
                {model.modalities.in.map((m) => (
                  <span key={`in-${m}`} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    入 · {m}
                  </span>
                ))}
                {model.modalities.out.map((m) => (
                  <span key={`out-${m}`} className="rounded-md bg-success/10 px-1.5 py-0.5 text-[11px] text-success-fg">
                    出 · {m}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}