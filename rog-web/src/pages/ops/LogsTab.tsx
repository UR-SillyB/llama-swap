import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Eraser, RefreshCw, Search, Terminal } from "lucide-react";
import { cn } from "@/lib/format";
import { usePlatformStore } from "@/stores/platform";
import { Segmented } from "./opsUi";

type LogSource = "engine" | "proxy" | "upstream" | "http";

const SOURCES: Array<{ key: LogSource; label: string }> = [
  { key: "engine", label: "引擎日志" },
  { key: "proxy", label: "代理日志" },
  { key: "upstream", label: "上游日志" },
  { key: "http", label: "HTTP 访问" },
];

const MAX_RENDER_LINES = 2000;
const MAX_STREAM_CHARS = 180_000;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function Highlighted({ text, query }: { text: string; query: string }): ReactNode {
  if (!query) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, "gi"));
  const lower = query.toLowerCase();
  return parts.map((p, i) =>
    p.toLowerCase() === lower ? (
      <mark key={i} className="rounded-xs bg-warning/30 px-0.5 text-inherit">
        {p}
      </mark>
    ) : (
      p
    ),
  );
}

export function LogsTab() {
  const models = usePlatformStore((s) => s.models);
  const logBuffers = usePlatformStore((s) => s.logBuffers);
  const clearLogs = usePlatformStore((s) => s.clearLogs);

  const [source, setSource] = useState<LogSource>("engine");
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [engineLog, setEngineLog] = useState("");
  const [streamStatus, setStreamStatus] = useState<"idle" | "connecting" | "streaming" | "error">("idle");
  const [reconnectTick, setReconnectTick] = useState(0);
  const [filter, setFilter] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 按运行中优先排列模型供选择
  const sortedModels = useMemo(() => {
    const isActive = (s: string) => s === "ready" || s === "starting";
    return [...models].sort((a, b) => {
      const ra = isActive(a.state) ? 1 : 0;
      const rb = isActive(b.state) ? 1 : 0;
      if (ra !== rb) return rb - ra;
      return a.id.localeCompare(b.id);
    });
  }, [models]);

  // 默认选中第一个运行中的模型（或列表第一个）
  useEffect(() => {
    if (!selectedModel && sortedModels.length > 0) {
      setSelectedModel(sortedModels[0].id);
    }
  }, [selectedModel, sortedModels]);

  // 实时流式读取单个模型的引擎日志：GET /logs/stream/{modelId}
  useEffect(() => {
    if (source !== "engine" || !selectedModel) return;
    const controller = new AbortController();
    let cancelled = false;
    setEngineLog("");
    setStreamStatus("connecting");

    const run = async () => {
      try {
        const res = await fetch(`/logs/stream/${encodeURIComponent(selectedModel)}`, {
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          if (!cancelled) {
            setStreamStatus("error");
            setEngineLog(`无法加载 ${selectedModel} 的日志 (HTTP ${res.status})\n`);
          }
          return;
        }
        if (!cancelled) setStreamStatus("streaming");
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let acc = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (cancelled || done) break;
          acc += decoder.decode(value, { stream: true });
          if (acc.length > MAX_STREAM_CHARS) acc = acc.slice(-MAX_STREAM_CHARS);
          setEngineLog(acc);
        }
      } catch (err) {
        if (!cancelled && (err as Error)?.name !== "AbortError") {
          setStreamStatus("error");
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [source, selectedModel, reconnectTick]);

  const buffer = source === "engine" ? engineLog : logBuffers[source];
  const lines = useMemo(() => buffer.split("\n").filter((l, i, arr) => !(l === "" && i === arr.length - 1)), [buffer]);
  const query = filter.trim();
  const filtered = useMemo(
    () => (query ? lines.filter((l) => l.toLowerCase().includes(query.toLowerCase())) : lines),
    [lines, query],
  );
  const rendered = useMemo(() => filtered.slice(-MAX_RENDER_LINES), [filtered]);
  const view = rendered.join("\n");

  useEffect(() => {
    if (!autoScroll) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view, autoScroll]);

  const download = () => {
    const blob = new Blob([buffer], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const name = source === "engine" ? `engine-${selectedModel}` : source;
    a.download = `rog-${name}-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented options={SOURCES} value={source} onChange={setSource} />
        {source === "engine" && (
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="h-8 max-w-[240px] rounded-lg border border-border bg-card px-2 text-xs outline-none focus:border-ring cursor-pointer"
          >
            {sortedModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.state === "ready" ? "● " : ""}
                {m.id}
              </option>
            ))}
          </select>
        )}
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-placeholder" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="过滤日志内容（高亮匹配）…"
            className="h-8 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-xs outline-none transition-colors placeholder:text-placeholder focus:border-ring"
          />
        </div>
        {source === "engine" && (
          <button
            type="button"
            onClick={() => setReconnectTick((v) => v + 1)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
            title="重连引擎日志流"
          >
            <RefreshCw className={cn("h-3 w-3", streamStatus === "connecting" && "animate-spin")} /> 重连
          </button>
        )}
        <button
          type="button"
          onClick={() => setAutoScroll((v) => !v)}
          className={cn(
            "h-8 rounded-lg border px-2.5 text-xs transition-colors cursor-pointer",
            autoScroll ? "border-primary bg-primary/10 text-link" : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          自动滚动 {autoScroll ? "开" : "关"}
        </button>
        <button
          type="button"
          onClick={() => (source === "engine" ? setEngineLog("") : clearLogs(source))}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:border-destructive hover:text-destructive-fg cursor-pointer"
        >
          <Eraser className="h-3 w-3" /> 清空
        </button>
        <button
          type="button"
          onClick={download}
          disabled={!buffer}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer"
        >
          <Download className="h-3 w-3" /> 下载日志
        </button>
      </div>

      <div className="flex items-center gap-2 px-1 text-[11px] text-subtle-foreground tabular-nums">
        <Terminal className="h-3 w-3" />
        <span>
          {source === "engine" ? `引擎 (${selectedModel || "未选择"})` : source} · 共 {lines.length.toLocaleString()} 行
          {query ? ` · 匹配 ${filtered.length.toLocaleString()} 行` : ""}
          {filtered.length > MAX_RENDER_LINES ? ` · 仅渲染最近 ${MAX_RENDER_LINES} 行` : ""}
        </span>
      </div>

      <div
        ref={scrollRef}
        className="min-h-[420px] flex-1 overflow-auto rounded-xl border border-border bg-surface-sunken p-3"
      >
        {rendered.length === 0 ? (
          <div className="flex h-full min-h-[380px] items-center justify-center text-xs text-subtle-foreground">
            {query
              ? "没有匹配该过滤条件的日志"
              : source === "engine"
                ? streamStatus === "connecting"
                  ? "正在连接引擎日志流…"
                  : "当前模型暂无输出日志（模型运行后将实时显示）"
                : "暂无日志输出"}
          </div>
        ) : (
          <pre className="font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-muted-foreground">
            <Highlighted text={view} query={query} />
          </pre>
        )}
      </div>
    </div>
  );
}
