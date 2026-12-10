import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Activity, ArrowRight, Cpu, ExternalLink, FileText, Gauge, MessageSquare, Palette,
  Power, Search, Terminal, X, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { formatGiB } from "@/lib/gpuFilter";
import { cn } from "@/lib/format";
import { mineruApi, studioApi } from "@/lib/api";
import type { Model } from "@/lib/types";

const MODEL_CATEGORIES = ["全部", "对话", "语音", "翻译", "检索与重排"] as const;
type ModelCategory = (typeof MODEL_CATEGORIES)[number];
const SPACE_CATEGORIES = new Set<ModelCategory>(["对话", "语音", "翻译"]);

function classifyModel(model: Model): ModelCategory {
  const text = `${model.id} ${model.name}`.toLowerCase();
  const caps = model.capabilities;
  if (caps?.embeddings || caps?.reranker || /embed|rerank|bge/.test(text)) return "检索与重排";
  if (caps?.audio_speech || caps?.audio_transcriptions || /tts|kokoro|indextts|whisper/.test(text)) return "语音";
  if (/mt3|translate/.test(text)) return "翻译";
  return "对话";
}

function chatHrefFor(model: Model, category: ModelCategory): string {
  const params = new URLSearchParams({ model: model.id });
  if (category === "语音") params.set("tab", /whisper|asr/i.test(model.id) ? "asr" : "tts");
  if (category === "翻译") params.set("tab", "translate");
  return `/chat?${params.toString()}`;
}

function detectStudioBusy(status: Record<string, unknown>): boolean {
  for (const key of ["busy", "gpu_active", "active", "running"]) {
    const value = status[key];
    if (value === true) return true;
    if (typeof value === "number" && value > 0) return true;
  }
  const jobs = status.active_jobs ?? status.running_jobs;
  return typeof jobs === "number" && jobs > 0;
}

type BadgeTone = "success" | "warning" | "primary" | "muted" | "destructive";
const BADGE_TONES: Record<BadgeTone, string> = {
  success: "bg-success/15 text-success-fg",
  warning: "bg-warning/15 text-warning-fg",
  primary: "bg-primary/10 text-primary",
  muted: "bg-muted text-subtle-foreground",
  destructive: "bg-destructive/10 text-destructive-fg",
};

function LiveBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap", BADGE_TONES[tone])}>
      {children}
    </span>
  );
}

function ToneBar({ percent, fixedTone }: { percent: number | undefined; fixedTone?: string }) {
  const pct = Math.min(100, Math.max(0, percent ?? 0));
  const fill = fixedTone ?? (pct >= 88 ? "bg-destructive" : pct >= 70 ? "bg-warning" : "bg-primary");
  return (
    <div className="h-1.5 rounded-full bg-muted overflow-hidden">
      <div className={cn("h-full rounded-full transition-all duration-300", fill)} style={{ width: `${pct}%` }} />
    </div>
  );
}

function MetricCard({ icon: Icon, iconClass, title, note, value, percent, barTone, footer }: {
  icon: LucideIcon; iconClass: string; title: string; note?: string; value: string;
  percent?: number; barTone?: string; footer?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Icon className={cn("h-3.5 w-3.5", iconClass)} />
          {title}
        </span>
        {note && <span className="text-[11px] text-subtle-foreground truncate">{note}</span>}
      </div>
      <div className="mt-2 font-mono tabular-nums text-lg font-semibold text-foreground">{value}</div>
      <div className="mt-2"><ToneBar percent={percent} fixedTone={barTone} /></div>
      {footer && <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-subtle-foreground">{footer}</div>}
    </section>
  );
}

interface Scenario {
  to: string; icon: LucideIcon; title: string; desc: string; badge: ReactNode;
  pills?: Array<{ label: string; to: string }>;
}

function ScenarioCard({ to, icon: Icon, title, desc, badge, pills }: Scenario) {
  return (
    <section className="group rounded-xl border border-border bg-card p-4 hover:border-border-strong transition-colors">
      <div className="flex items-start justify-between gap-3">
        <Link to={to} className="flex items-center gap-2.5 min-w-0">
          <span className="h-9 w-9 rounded-lg bg-surface-sunken border border-border flex items-center justify-center shrink-0 group-hover:border-primary/40 transition-colors">
            <Icon className="h-4.5 w-4.5 text-primary" />
          </span>
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-foreground">
            {title}
            <ArrowRight className="h-3.5 w-3.5 text-subtle-foreground opacity-0 group-hover:opacity-100 transition-all" />
          </span>
        </Link>
        {badge}
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{desc}</p>
      {pills && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {pills.map((pill) => (
            <Link key={pill.to} to={pill.to} className="inline-flex items-center px-2.5 py-1 rounded-lg border border-border bg-surface-sunken text-[11px] font-medium text-muted-foreground hover:text-foreground hover:border-border-strong transition-colors">
              {pill.label}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

function ModelRow({ m, onLoad, onUnload }: { m: Model; onLoad: (id: string) => void; onUnload: (id: string) => void }) {
  const cat = classifyModel(m);
  const isReady = m.state === "ready";
  const isLoading = m.state === "starting" || m.state === "stopping";
  const statusLabel = isReady ? "运行中" : isLoading ? "加载中" : "待命";
  const ctx = m.context_length && m.context_length > 0 ? `${Math.round(m.context_length / 1024)}K 上下文` : null;
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/40 transition-colors">
      <span className={cn("h-2 w-2 rounded-full shrink-0", isReady ? "bg-success" : isLoading ? "bg-warning animate-pulse" : "bg-muted-foreground/40")} title={statusLabel} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-medium text-foreground truncate" title={m.id}>{m.id}</span>
          <span className="shrink-0 px-1.5 py-px rounded bg-muted text-[10px] text-subtle-foreground">{cat}</span>
          <span className="shrink-0 text-[10px] text-subtle-foreground">{statusLabel}</span>
        </div>
        <div className="mt-0.5 text-[11px] text-muted-foreground truncate">
          {m.description || m.name || "暂无描述"}
          {ctx && <span className="text-subtle-foreground"> · {ctx}</span>}
        </div>
      </div>
      {cat !== "检索与重排" && (
        <Link to={chatHrefFor(m, cat)} className="shrink-0 inline-flex items-center h-7 px-2.5 rounded-lg border border-border bg-card text-[11px] font-medium text-muted-foreground hover:text-primary hover:border-primary/40 transition-colors">
          进入对话
        </Link>
      )}
      <button type="button" disabled={isLoading} onClick={() => (isReady ? onUnload(m.id) : onLoad(m.id))} className={cn("shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed", isReady ? "border-border bg-card text-muted-foreground hover:text-destructive-fg hover:border-destructive/40" : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15")}>
        {isReady ? (<><Power className="h-3 w-3" />释放</>) : "唤醒"}
      </button>
    </li>
  );
}

const PRO_TOOLS = [
  { to: "/ops/developer", label: "API 接入与调试", icon: Terminal },
  { to: "/ops/monitor", label: "算力与监控", icon: Gauge },
  { to: "/ops/activity", label: "请求与诊断", icon: Activity },
];

export function HomePage() {
  const siteTitle = usePlatformStore((s) => s.siteTitle);
  const connectionState = usePlatformStore((s) => s.connectionState);
  const models = usePlatformStore((s) => s.models);
  const inflightCount = usePlatformStore((s) => s.inflight.length);
  const gpuSummary = usePlatformStore((s) => s.gpuSummary);
  const sysSummary = usePlatformStore((s) => s.sysSummary);
  const activeAlerts = usePlatformStore((s) => s.alerts?.active_count ?? 0);
  const setCmdOpen = usePlatformStore((s) => s.setCmdOpen);
  const loadModel = usePlatformStore((s) => s.loadModel);
  const unloadModel = usePlatformStore((s) => s.unloadModel);

  const [studioBusy, setStudioBusy] = useState<boolean | null>(null);
  const [mineruQueue, setMineruQueue] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof MODEL_CATEGORIES)[number]>("全部");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const status = await studioApi.getStatus();
        if (alive) setStudioBusy(detectStudioBusy(status));
      } catch { if (alive) setStudioBusy(null); }
      try {
        const status = await mineruApi.getStatus();
        if (alive) setMineruQueue(status.batch.running_count + status.batch.queued_files);
      } catch { if (alive) setMineruQueue(null); }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 20_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  const visibleModels = useMemo(() => models.filter((m) => !m.unlisted), [models]);
  const runningModels = useMemo(() => visibleModels.filter((m) => m.state === "ready" || m.state === "starting"), [visibleModels]);
  const spaceModels = useMemo(() => visibleModels.filter((m) => SPACE_CATEGORIES.has(classifyModel(m))), [visibleModels]);
  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of visibleModels) map.set(classifyModel(m), (map.get(classifyModel(m)) ?? 0) + 1);
    return map;
  }, [visibleModels]);
  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleModels.filter((m) => {
      if (category !== "全部" && classifyModel(m) !== category) return false;
      return !q || `${m.id} ${m.name} ${m.description}`.toLowerCase().includes(q);
    });
  }, [visibleModels, query, category]);

  const scenarios: Scenario[] = [
    {
      to: "/chat", icon: MessageSquare, title: "对话与语音",
      desc: "LLM 推理对话、思考过程、多模态识图、Kokoro/IndexTTS 语音合成、Whisper 转写与即时翻译。",
      badge: <LiveBadge tone="primary">{spaceModels.length} 可用 · {spaceModels.filter((m) => m.state === "ready").length} 运行中</LiveBadge>,
      pills: [{ label: "开始对话", to: "/chat" }, { label: "语音合成", to: "/chat?tab=tts" }, { label: "即时翻译", to: "/chat?tab=translate" }],
    },
    {
      to: "/studio", icon: Palette, title: "图像与视频",
      desc: "文生图、模型对战、智能修图、局部重绘、画质修复与视频超分。",
      badge: studioBusy === null ? <LiveBadge tone="muted">检测中…</LiveBadge> : studioBusy ? <LiveBadge tone="warning">创作中</LiveBadge> : <LiveBadge tone="success">待命</LiveBadge>,
    },
    {
      to: "/docs", icon: FileText, title: "文档解析",
      desc: "PDF 与扫描件转 Markdown / LaTeX 公式，支持单文档解析与批量后台队列。",
      badge: mineruQueue === null ? <LiveBadge tone="muted">检测中…</LiveBadge> : mineruQueue > 0 ? <LiveBadge tone="warning">{mineruQueue} 队列任务</LiveBadge> : <LiveBadge tone="success">队列空闲</LiveBadge>,
      pills: [{ label: "单文档解析", to: "/docs" }, { label: "批量后台队列", to: "/docs?tab=batch" }],
    },
    {
      to: "/ops", icon: Activity, title: "运维控制台",
      desc: "显卡与内存监控、Token 用量统计、模型调度、请求诊断与日志。",
      badge: activeAlerts > 0 ? <LiveBadge tone="destructive">{activeAlerts} 条活跃告警</LiveBadge> : <LiveBadge tone="success">系统健康</LiveBadge>,
    },
  ];

  const online = connectionState === "connected";

  return (
    <div className="mx-auto w-full max-w-[1200px] px-3 sm:px-5 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{siteTitle}</h1>
          <span className={cn("inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-medium border", online ? "bg-success/15 text-success-fg border-success/25" : "bg-warning/15 text-warning-fg border-warning/30")}>
            <span className={cn("h-1.5 w-1.5 rounded-full", online ? "bg-success" : "bg-warning animate-pulse")} />
            {online ? "实时在线" : "重连中"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/ops" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary-hover transition-colors">打开运维总览<ArrowRight className="h-3.5 w-3.5" /></Link>
          <button type="button" onClick={() => setCmdOpen(true)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-card hover:bg-accent/70 text-xs text-muted-foreground transition-colors cursor-pointer"><Search className="h-3.5 w-3.5" />⌘K 快速检索</button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <MetricCard
          icon={Zap} iconClass="text-primary" title="显存" note={gpuSummary?.label ?? "未检测到计算卡"}
          value={gpuSummary ? `${formatGiB(gpuSummary.used)} / ${formatGiB(gpuSummary.total)} GiB` : "—"}
          percent={gpuSummary?.memPercent}
          footer={<><span>GPU {gpuSummary?.util !== undefined ? `${Math.round(gpuSummary.util)}%` : "—"}</span><span>{gpuSummary?.temp !== undefined ? `${Math.round(gpuSummary.temp)}°C` : "—"}{gpuSummary?.power !== undefined ? ` · ${Math.round(gpuSummary.power)}W` : ""}</span></>}
        />
        <MetricCard
          icon={Cpu} iconClass="text-chart-2" title="系统内存 & CPU"
          value={sysSummary.total ? `${formatGiB(sysSummary.used)} / ${formatGiB(sysSummary.total)} GiB` : "—"}
          percent={sysSummary.memPercent} barTone="bg-chart-2"
          footer={<><span>CPU {sysSummary.cpu !== undefined ? `${sysSummary.cpu.toFixed(1)}%` : "—"}</span><span>Load 1m {sysSummary.load1m !== undefined ? sysSummary.load1m.toFixed(2) : "—"}</span></>}
        />
        <section className="rounded-xl border border-border bg-card p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Activity className="h-3.5 w-3.5 text-success" />
              活跃模型与推理
            </span>
            <span className="text-[11px] font-mono tabular-nums text-subtle-foreground">{runningModels.length} 运行 · {inflightCount} 请求</span>
          </div>
          <div className="mt-2 font-mono tabular-nums text-lg font-semibold text-foreground">
            {runningModels.length}
            <span className="text-xs font-normal text-muted-foreground ml-1.5">个模型占用显存 · {inflightCount} 条在途请求</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {runningModels.length === 0 ? (
              <span className="text-[11px] text-subtle-foreground py-1">暂无运行中的模型</span>
            ) : (
              <>
                {runningModels.slice(0, 6).map((m) => (
                  <span key={m.id} className="inline-flex items-center gap-0.5 pl-2 pr-0.5 rounded-full border border-border bg-surface-sunken text-[11px] font-mono">
                    <Link to={`/chat?model=${encodeURIComponent(m.id)}`} className="py-0.5 text-foreground hover:text-primary transition-colors" title={`进入对话 ${m.id}`}>{m.id}</Link>
                    <button type="button" onClick={() => void unloadModel(m.id)} className="p-1 rounded-full text-subtle-foreground hover:text-destructive-fg hover:bg-destructive/10 transition-colors cursor-pointer" title={`释放 ${m.id} 显存`} aria-label={`释放 ${m.id}`}><X className="h-2.5 w-2.5" /></button>
                  </span>
                ))}
                {runningModels.length > 6 && <span className="text-[11px] text-subtle-foreground py-0.5">+{runningModels.length - 6}</span>}
              </>
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {scenarios.map((s) => <ScenarioCard key={s.to} {...s} />)}
      </div>

      <section className="rounded-xl border border-border bg-card">
        <div className="px-4 pt-4 pb-3 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">模型快速启动</h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">共 {visibleModels.length} 个可见模型 · 按能力自动分类</p>
          </div>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-subtle-foreground" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索模型 ID / 名称 / 描述…" className="h-8 w-64 pl-8 pr-2.5 rounded-lg border border-border bg-surface-sunken text-xs text-foreground outline-none placeholder:text-placeholder focus:border-border-strong transition-colors" />
          </div>
        </div>
        <div className="px-4 py-2.5 border-b border-border flex flex-wrap gap-1.5">
          {MODEL_CATEGORIES.map((c) => {
            const count = c === "全部" ? visibleModels.length : (categoryCounts.get(c) ?? 0);
            const active = category === c;
            return (
              <button key={c} type="button" onClick={() => setCategory(c)} className={cn("inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer", active ? "bg-primary/10 text-primary border-primary/30" : "bg-card text-muted-foreground border-border hover:border-border-strong hover:text-foreground")}>
                {c}
                <span className="font-mono tabular-nums text-[10px] opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
        <ul className="divide-y divide-border">
          {filteredModels.length === 0 && <li className="px-4 py-8 text-center text-xs text-muted-foreground">没有匹配的模型，换个关键词或分类试试</li>}
          {filteredModels.map((m) => (
            <ModelRow key={m.id} m={m} onLoad={(id) => void loadModel(id)} onUnload={(id) => void unloadModel(id)} />
          ))}
        </ul>
      </section>

      <footer className="rounded-xl border border-border bg-surface-sunken px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        <span className="font-medium text-subtle-foreground">专业工具</span>
        {PRO_TOOLS.map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors"><Icon className="h-3.5 w-3.5" />{label}</Link>
        ))}
        <a href="/comfyui/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors"><ExternalLink className="h-3.5 w-3.5" />ComfyUI 原生节点界面</a>
      </footer>
    </div>
  );
}