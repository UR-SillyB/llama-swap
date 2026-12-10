import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Copy, Languages, Loader2, Sparkles, Square } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { cn } from "@/lib/format";
import { estimateTokens, isChatModel, streamChatCompletions } from "./chatStore";

const MT_MODELS = ["hy-mt3", "hy-mt3-gpu", "hy-mt3-cpu"];
const LANGS = ["自动检测", "中文", "英文", "日文", "韩文", "法文", "德文"] as const;
const STYLES = ["自然流畅", "学术正式", "技术文档", "口语地道"] as const;
const LANG_EN: Record<string, string> = {
  中文: "Chinese", 英文: "English", 日文: "Japanese", 韩文: "Korean", 法文: "French", 德文: "German",
};

interface Metrics {
  ttftMs?: number;
  tps?: number;
  tokens?: number;
  done: boolean;
}

function buildSystemPrompt(src: string, tgt: string, style: string): string {
  const target = LANG_EN[tgt] ?? tgt;
  const direction = src === "自动检测" ? `自动检测源语言并翻译为${target}` : `将${LANG_EN[src] ?? src}翻译为${target}`;
  return `你是一名专业笔译译者。${direction}，译文风格要求：${style}。保持术语、数字与格式准确，只输出译文本身，不要添加解释、注释或原文。`;
}

export function TranslateView() {
  const models = usePlatformStore((s) => s.models);

  const candidates = useMemo(() => {
    const chat = models.filter((m) => !m.unlisted && isChatModel(m));
    const mt = MT_MODELS.map((id) => chat.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m);
    const rest = chat.filter((m) => !MT_MODELS.includes(m.id));
    return [...mt, ...rest];
  }, [models]);

  const [model, setModel] = useState("");
  const [srcLang, setSrcLang] = useState<(typeof LANGS)[number]>("自动检测");
  const [tgtLang, setTgtLang] = useState<(typeof LANGS)[number]>("中文");
  const [style, setStyle] = useState<(typeof STYLES)[number]>("自然流畅");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [streaming, setStreaming] = useState(false);

  const effectiveModel = candidates.some((m) => m.id === model)
    ? model
    : (candidates.find((m) => MT_MODELS.includes(m.id) && m.state === "ready") ?? candidates.find((m) => MT_MODELS.includes(m.id)) ?? candidates.find((m) => m.state === "ready") ?? candidates[0])?.id ?? "";

  const abortRef = useRef<AbortController | null>(null);
  const outRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    const el = outRef.current;
    if (el && streaming) el.scrollTop = el.scrollHeight;
  }, [output, streaming]);

  const swap = () => {
    setSrcLang(tgtLang);
    setTgtLang(srcLang === "自动检测" ? "中文" : srcLang);
    setInput(output);
    setOutput("");
    setMetrics(null);
  };

  const translate = async () => {
    const text = input.trim();
    if (!text || streaming || !effectiveModel) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    setOutput("");
    setMetrics({ done: false });
    const startedAt = Date.now();
    let firstAt: number | undefined;
    let full = "";
    let tokens = 0;
    let usageCompletion: number | undefined;
    try {
      await streamChatCompletions(
        {
          model: effectiveModel,
          messages: [
            { role: "system", content: buildSystemPrompt(srcLang, tgtLang, style) },
            { role: "user", content: text },
          ],
          stream: true,
          stream_options: { include_usage: true },
          temperature: 0.3,
          top_p: 0.9,
        },
        controller.signal,
        (ev) => {
          if (ev.kind === "delta") {
            if (firstAt == null && ev.content) firstAt = Date.now();
            full += ev.content;
            tokens = usageCompletion ?? estimateTokens(full);
            const tps = firstAt != null && Date.now() - firstAt > 200 ? tokens / ((Date.now() - firstAt) / 1000) : undefined;
            setMetrics({ ttftMs: firstAt != null ? firstAt - startedAt : undefined, tps, tokens, done: false });
            setOutput(full);
          } else if (ev.usage?.completion_tokens != null) {
            usageCompletion = ev.usage.completion_tokens;
            tokens = usageCompletion;
            setMetrics((m) => ({ ttftMs: m?.ttftMs, tps: m?.tps, tokens, done: m?.done ?? false }));
          } else if (ev.timings?.predicted_per_second) {
            const tps = ev.timings.predicted_per_second;
            setMetrics((m) => ({ ttftMs: m?.ttftMs, tps, tokens: m?.tokens, done: m?.done ?? false }));
          }
        },
      );
      setMetrics((m) => ({ ...m, done: true }));
    } catch (err) {
      if ((err as Error).name !== "AbortError") setOutput((prev) => prev || `翻译失败：${(err as Error).message}`);
      setMetrics((m) => ({ ...m, done: true }));
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const selectCls = "h-9 px-2 rounded-lg border border-border bg-card text-xs text-foreground focus:outline-none focus:border-ring";

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <select value={effectiveModel} onChange={(e) => setModel(e.target.value)} className={cn(selectCls, "font-mono min-w-40")} aria-label="翻译模型">
            {candidates.length === 0 && <option value="">暂无可用模型</option>}
            {candidates.map((m) => (
              <option key={m.id} value={m.id}>{m.id}{m.state === "ready" ? " · 就绪" : ""}</option>
            ))}
          </select>
          <div className="flex items-center gap-1 ml-auto">
            {STYLES.map((s) => (
              <button
                key={s}
                onClick={() => setStyle(s)}
                className={cn(
                  "h-7 px-2.5 rounded-full text-[11px] border transition-colors",
                  s === style ? "border-primary/50 bg-primary/10 text-primary font-medium" : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-center">
          <select value={srcLang} onChange={(e) => setSrcLang(e.target.value as (typeof LANGS)[number])} className={selectCls} aria-label="源语言">
            {LANGS.map((l) => <option key={l} value={l}>{l === "自动检测" ? l : `源语言：${l}`}</option>)}
          </select>
          <button
            onClick={swap}
            aria-label="交换语言"
            className="justify-self-center h-8 w-8 rounded-lg border border-border text-muted-foreground hover:text-primary hover:border-primary/40 flex items-center justify-center transition-colors"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>
          <select value={tgtLang} onChange={(e) => setTgtLang(e.target.value as (typeof LANGS)[number])} className={selectCls} aria-label="目标语言">
            {LANGS.filter((l) => l !== "自动检测").map((l) => <option key={l} value={l}>目标语言：{l}</option>)}
          </select>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-4 flex flex-col min-h-72">
            <div className="flex items-center gap-2 mb-2">
              <Languages className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-semibold text-muted-foreground">原文{srcLang !== "自动检测" ? `（${srcLang}）` : ""}</h2>
              <span className="ml-auto text-[10px] text-subtle-foreground tabular-nums">{[...input].length} 字</span>
            </div>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void translate(); } }}
              placeholder="粘贴或输入需要翻译的文本…（Ctrl/⌘+Enter 快速翻译）"
              className="flex-1 resize-none bg-transparent text-[13px] leading-relaxed text-foreground placeholder:text-placeholder focus:outline-none"
            />
          </section>

          <section className="rounded-xl border border-border bg-card p-4 flex flex-col min-h-72">
            <div className="flex items-center gap-2 mb-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-semibold text-muted-foreground">译文（{tgtLang} · {style}）</h2>
              {metrics && (
                <span className="ml-auto text-[10px] text-subtle-foreground tabular-nums">
                  {metrics.ttftMs != null && <>首字 {Math.round(metrics.ttftMs)}ms</>}
                  {metrics.tps != null && <> · {metrics.tps.toFixed(1)} tok/s</>}
                  {metrics.tokens != null && <> · {metrics.tokens} tokens</>}
                </span>
              )}
            </div>
            <div ref={outRef} className="flex-1 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap break-words">
              {output || <span className="text-subtle-foreground">译文将在这里流式显示…</span>}
              {streaming && output && <span className="inline-block h-3.5 w-1.5 ml-0.5 bg-primary animate-pulse align-middle" />}
            </div>
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {streaming ? (
            <button
              onClick={() => abortRef.current?.abort()}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-destructive/40 text-destructive-fg text-xs font-medium hover:bg-destructive/10 transition-colors"
            >
              <Square className="h-3.5 w-3.5 fill-current" /> 停止
            </button>
          ) : (
            <button
              onClick={() => void translate()}
              disabled={!input.trim() || !effectiveModel}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary-hover disabled:opacity-40 transition-colors"
            >
              {metrics && !metrics.done && output ? <Loader2 className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
              翻译
            </button>
          )}
          <button
            onClick={() => { if (output) void navigator.clipboard.writeText(output); }}
            disabled={!output}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground hover:border-border-strong disabled:opacity-40 transition-colors"
          >
            <Copy className="h-3.5 w-3.5" /> 复制译文
          </button>
          <button
            onClick={() => { setInput(""); setOutput(""); setMetrics(null); }}
            className="h-9 px-3 rounded-lg text-xs text-subtle-foreground hover:text-foreground transition-colors"
          >
            清空
          </button>
        </div>
      </div>
    </div>
  );
}