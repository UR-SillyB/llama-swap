import { useEffect, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import {
  Brain, Check, ChevronDown, Copy, ImagePlus, Loader2, MessageSquare, Plus, RefreshCw,
  Send, SlidersHorizontal, Square, Trash2, X, Zap, ZapOff,
} from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { cn, formatDurationMs, formatRelativeTime } from "@/lib/format";
import { renderMarkdown } from "@/lib/markdown";
import type { Model } from "@/lib/types";
import { newId, parseThinkBlocks, type Conversation, type StoredMessage } from "./chatStore";

export interface PendingImage { id: string; dataUrl: string; name: string }
export interface LiveMeta { msgId: string; ttftMs?: number; tps?: number; tokens: number }
export interface ChatParams { temperature: number; top_p: number; max_tokens: number }

export function SidebarPanel(props: {
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-3 border-b border-border">
        <button
          onClick={props.onNew}
          className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-primary text-primary-foreground text-[13px] font-medium hover:bg-primary-hover transition-colors"
        >
          <Plus className="h-4 w-4" /> 新对话
        </button>
      </div>
      <div className="flex-1 overflow-y-auto py-2 px-2 space-y-1">
        {props.conversations.length === 0 && <p className="px-2 py-6 text-center text-xs text-subtle-foreground">暂无历史对话</p>}
        {props.conversations.map((c) => (
          <div
            key={c.id}
            onClick={() => props.onSelect(c.id)}
            className={cn(
              "group flex items-start gap-2 rounded-lg px-2.5 py-2 cursor-pointer transition-colors",
              c.id === props.activeId ? "bg-accent" : "hover:bg-muted",
            )}
          >
            <MessageSquare className={cn("h-3.5 w-3.5 mt-0.5 shrink-0", c.id === props.activeId ? "text-primary" : "text-subtle-foreground")} />
            <div className="flex-1 min-w-0">
              <p className="truncate text-[13px] font-medium text-foreground">{c.title}</p>
              <p className="text-[10px] text-subtle-foreground mt-0.5">{formatRelativeTime(c.updatedAt)} · {c.messages.length} 条</p>
            </div>
            <button
              onClick={(e) => { e.stopPropagation(); props.onDelete(c.id); }}
              aria-label="删除对话"
              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-destructive/10 hover:text-destructive-fg text-subtle-foreground transition-opacity"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MessageBubble(props: {
  msg: StoredMessage;
  live?: LiveMeta;
  isStreaming: boolean;
  onCopy: (text: string) => void;
  onRegenerate: () => void;
}) {
  const { msg, isStreaming } = props;
  if (msg.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] sm:max-w-[70%] space-y-2">
          {msg.images?.length ? (
            <div className="flex flex-wrap gap-2 justify-end">
              {msg.images.map((src, i) => (
                <img key={i} src={src} alt={`附件 ${i + 1}`} className="max-h-40 max-w-[220px] rounded-xl border border-border object-cover" />
              ))}
            </div>
          ) : null}
          {msg.text && (
            <div className="rounded-2xl rounded-tr-sm bg-primary text-primary-foreground px-4 py-2.5 text-[14px] whitespace-pre-wrap break-words">
              {msg.text}
            </div>
          )}
        </div>
      </div>
    );
  }

  const parsed = isStreaming ? parseThinkBlocks(msg.text) : null;
  const reasoning = [msg.reasoning, parsed?.reasoning].filter(Boolean).join("\n\n");
  const content = isStreaming ? (parsed?.content ?? "") : msg.text;
  const stats = msg.stats;

  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] sm:max-w-[85%] w-full rounded-2xl rounded-tl-sm border border-border bg-card px-4 py-3">
        {reasoning && (
          <details className="mb-2 rounded-lg border border-border bg-surface-sunken">
            <summary className="cursor-pointer select-none flex items-center gap-1.5 px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">
              <Brain className="h-3.5 w-3.5 text-primary" /> 深度思考过程
            </summary>
            <div className="border-t border-border px-3 py-2 max-h-64 overflow-y-auto text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">
              {reasoning}
            </div>
          </details>
        )}
        {content ? (
          <div className="rog-prose [&>*:first-child]:mt-0 [&>*:last-child]:mb-0" dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
        ) : isStreaming ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> 思考中…</p>
        ) : null}
        {msg.error && <p className="mt-2 text-xs text-destructive-fg">生成失败：{msg.error}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-subtle-foreground">
          {isStreaming ? (
            <span className="inline-flex items-center gap-1.5 text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              生成中{props.live?.ttftMs ? ` · TTFT ${Math.round(props.live.ttftMs)}ms` : ""}{props.live?.tps ? ` · ${props.live.tps.toFixed(1)} tok/s` : ""}
            </span>
          ) : stats ? (
            <span>
              {stats.ttftMs != null && <>TTFT {Math.round(stats.ttftMs)}ms · </>}
              {stats.tps != null && <>{stats.tps.toFixed(1)} tok/s · </>}
              {stats.promptTokens != null && <>输入 {stats.promptTokens} / </>}
              {stats.completionTokens != null && <>输出 {stats.completionTokens}</>}
              {stats.durationMs != null && <> · {formatDurationMs(stats.durationMs)}</>}
            </span>
          ) : null}
          <span className="ml-auto inline-flex items-center gap-1">
            <button
              onClick={() => props.onCopy(msg.text)}
              disabled={!msg.text}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted disabled:opacity-40 transition-colors"
            >
              <Copy className="h-3 w-3" /> 复制
            </button>
            <button
              onClick={props.onRegenerate}
              disabled={isStreaming}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted disabled:opacity-40 transition-colors"
            >
              <RefreshCw className="h-3 w-3" /> 重新生成
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

export function ModelPicker(props: { models: Model[]; value: string; onSelect: (id: string) => void }) {
  const loadModel = usePlatformStore((s) => s.loadModel);
  const unloadModel = usePlatformStore((s) => s.unloadModel);
  const [open, setOpen] = useState(false);
  const active = props.models.find((m) => m.id === props.value);
  const ready = active?.state === "ready";

  return (
    <div className="relative flex items-center gap-2 min-w-0">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 h-8 px-3 rounded-lg border border-border bg-card hover:border-border-strong text-xs font-mono transition-colors"
      >
        <span className={cn("h-2 w-2 rounded-full shrink-0", ready ? "bg-success" : active?.state === "starting" ? "bg-warning animate-pulse" : "bg-border-strong")} />
        <span className="max-w-[150px] truncate">{props.value || "选择模型"}</span>
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-9 z-40 w-80 max-w-[90vw] rounded-xl border border-border bg-popover shadow-lg overflow-hidden">
            <p className="px-3 py-2 text-[10px] uppercase tracking-wide text-subtle-foreground border-b border-border">聊天模型（{props.models.length}）</p>
            <div className="max-h-72 overflow-y-auto py-1">
              {props.models.length === 0 && <p className="px-3 py-4 text-xs text-subtle-foreground">暂无可用聊天模型，请检查模型配置</p>}
              {props.models.map((m) => (
                <button key={m.id} onClick={() => { props.onSelect(m.id); setOpen(false); }} className="w-full flex items-center gap-2 px-3 py-2 hover:bg-muted text-left">
                  <span className={cn("h-2 w-2 rounded-full shrink-0", m.state === "ready" ? "bg-success" : m.state === "starting" ? "bg-warning" : "bg-border-strong")} />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate font-mono text-xs text-foreground">{m.id}</span>
                    <span className="block truncate text-[10px] text-subtle-foreground">{m.name || m.description || m.state}</span>
                  </span>
                  {m.id === props.value && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {active && (
        <button
          onClick={() => void (ready ? unloadModel(active.id) : loadModel(active.id))}
          title={ready ? "卸载模型，释放显存" : "唤醒模型，加载到显存"}
          className={cn(
            "inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium border shrink-0 transition-colors",
            ready ? "border-border text-muted-foreground hover:text-destructive-fg hover:border-destructive/40" : "border-primary/40 text-primary hover:bg-primary/10",
          )}
        >
          {ready ? <ZapOff className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
          {ready ? "释放" : "唤醒"}
        </button>
      )}
    </div>
  );
}

export function ParamsDrawer(props: {
  open: boolean;
  onClose: () => void;
  params: ChatParams;
  onParams: Dispatch<SetStateAction<ChatParams>>;
  systemPrompt: string | null;
  onSystemPrompt: (value: string) => void;
}) {
  if (!props.open) return null;
  const slider = "w-full accent-[var(--primary)]";
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={props.onClose} />
      <aside className="relative w-[300px] max-w-[88vw] h-full bg-card border-l border-border p-4 flex flex-col gap-5 overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold"><SlidersHorizontal className="h-4 w-4 text-primary" /> 推理参数</h3>
          <button onClick={props.onClose} aria-label="关闭参数面板" className="p-1 rounded hover:bg-muted text-muted-foreground"><X className="h-4 w-4" /></button>
        </div>
        <label className="block text-xs text-muted-foreground">
          <span className="flex justify-between mb-1.5"><span>Temperature</span><span className="font-mono text-foreground">{props.params.temperature.toFixed(2)}</span></span>
          <input type="range" min={0} max={2} step={0.05} value={props.params.temperature} onChange={(e) => props.onParams((p) => ({ ...p, temperature: Number(e.target.value) }))} className={slider} />
        </label>
        <label className="block text-xs text-muted-foreground">
          <span className="flex justify-between mb-1.5"><span>Top P</span><span className="font-mono text-foreground">{props.params.top_p.toFixed(2)}</span></span>
          <input type="range" min={0} max={1} step={0.05} value={props.params.top_p} onChange={(e) => props.onParams((p) => ({ ...p, top_p: Number(e.target.value) }))} className={slider} />
        </label>
        <label className="block text-xs text-muted-foreground">
          <span className="block mb-1.5">Max Tokens（0 表示不限制）</span>
          <input
            type="number" min={0} max={128000} value={props.params.max_tokens}
            onChange={(e) => props.onParams((p) => ({ ...p, max_tokens: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}
            className="w-full h-8 px-2 rounded-lg border border-border bg-background text-foreground font-mono text-xs focus:outline-none focus:border-ring"
          />
        </label>
        <label className="block text-xs text-muted-foreground flex-1 flex flex-col min-h-24">
          <span className="block mb-1.5">系统提示词（System Prompt）</span>
          {props.systemPrompt != null ? (
            <textarea
              value={props.systemPrompt}
              onChange={(e) => props.onSystemPrompt(e.target.value)}
              placeholder="例如：你是一名资深运维专家，回答简明扼要。"
              className="flex-1 resize-none rounded-lg border border-border bg-background p-2 text-xs leading-relaxed text-foreground placeholder:text-placeholder focus:outline-none focus:border-ring"
            />
          ) : (
            <p className="text-[11px] text-subtle-foreground">开始新对话后可设置系统提示词。</p>
          )}
        </label>
      </aside>
    </div>
  );
}

export function Composer(props: {
  model: string;
  input: string;
  onInput: (value: string) => void;
  images: PendingImage[];
  onImages: Dispatch<SetStateAction<PendingImage[]>>;
  streaming: boolean;
  onSend: () => void;
  onStop: () => void;
  taRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { input, images, onImages } = props;

  useEffect(() => {
    const el = props.taRef.current;
    if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; }
  }, [input, props.taRef]);

  const addImageFiles = (files: FileList | File[]) => {
    Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, 4)
      .forEach((f) => {
        const reader = new FileReader();
        reader.onload = () => onImages((prev) => [...prev, { id: newId(), dataUrl: String(reader.result), name: f.name }].slice(0, 4));
        reader.readAsDataURL(f);
      });
  };

  return (
    <div className="shrink-0 border-t border-border p-3">
      <div className="max-w-3xl mx-auto">
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {images.map((img) => (
              <div key={img.id} className="relative group">
                <img src={img.dataUrl} alt={img.name} className="h-14 w-14 rounded-lg border border-border object-cover" />
                <button
                  onClick={() => onImages((prev) => prev.filter((i) => i.id !== img.id))}
                  aria-label="移除图片"
                  className="absolute -top-1.5 -right-1.5 h-4.5 w-4.5 rounded-full bg-foreground text-background flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-border bg-card p-2 focus-within:border-ring transition-colors">
          <label className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground cursor-pointer shrink-0" title="上传图片（也可直接粘贴）">
            <ImagePlus className="h-4.5 w-4.5" />
            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) addImageFiles(e.target.files); e.target.value = ""; }} />
          </label>
          <textarea
            ref={props.taRef}
            value={input}
            onChange={(e) => props.onInput(e.target.value)}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
              if (files.length) { e.preventDefault(); addImageFiles(files); }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); props.onSend(); }
            }}
            rows={1}
            placeholder={props.model ? `向 ${props.model} 提问…（Enter 发送，Shift+Enter 换行）` : "请先选择聊天模型…"}
            className="flex-1 resize-none bg-transparent px-1 py-1.5 text-[14px] leading-relaxed placeholder:text-placeholder focus:outline-none max-h-40"
          />
          {props.streaming ? (
            <button
              onClick={props.onStop}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-destructive/40 text-destructive-fg text-xs font-medium hover:bg-destructive/10 shrink-0 transition-colors"
            >
              <Square className="h-3.5 w-3.5 fill-current" /> 停止生成
            </button>
          ) : (
            <button
              onClick={props.onSend}
              disabled={!input.trim() && images.length === 0}
              aria-label="发送"
              className="h-9 w-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center hover:bg-primary-hover disabled:opacity-40 shrink-0 transition-colors"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="mt-1 text-[10px] text-subtle-foreground">Enter 发送 · Shift+Enter 换行 · 支持粘贴截图进行视觉问答</p>
      </div>
    </div>
  );
}