import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MessageSquare, PanelLeft, SlidersHorizontal } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { cn } from "@/lib/format";
import {
  consumeComposerDraft, createConversation, estimateTokens, isChatModel, loadConversations,
  MAX_CONVERSATIONS, newId, parseThinkBlocks, saveConversations, streamChatCompletions, titleFromText,
  type Conversation, type StoredMessage,
} from "./chatStore";
import {
  Composer, MessageBubble, ModelPicker, ParamsDrawer, SidebarPanel,
  type ChatParams, type LiveMeta, type PendingImage,
} from "./ChatWidgets";

function buildApiMessages(systemPrompt: string, history: StoredMessage[]): Array<Record<string, unknown>> {
  const msgs: Array<Record<string, unknown>> = [];
  if (systemPrompt.trim()) msgs.push({ role: "system", content: systemPrompt.trim() });
  for (const m of history) {
    if (m.role === "user" && m.images?.length) {
      msgs.push({
        role: "user",
        content: [{ type: "text", text: m.text || "请描述这张图片。" }, ...m.images.map((url) => ({ type: "image_url", image_url: { url } }))],
      });
    } else {
      msgs.push({ role: m.role, content: m.text });
    }
  }
  return msgs;
}

export function ChatView() {
  const models = usePlatformStore((s) => s.models);
  const pushToast = usePlatformStore((s) => s.pushToast);

  const [searchParams, setSearchParams] = useSearchParams();
  const modelParam = searchParams.get("model") ?? "";
  const chatModels = useMemo(() => models.filter((m) => !m.unlisted && isChatModel(m)), [models]);
  const activeModel = useMemo(
    () => chatModels.find((m) => m.id === modelParam) ?? chatModels.find((m) => m.state === "ready") ?? chatModels[0],
    [chatModels, modelParam],
  );
  const model = activeModel?.id ?? modelParam;

  const [conversations, setConversations] = useState<Conversation[]>(loadConversations);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [params, setParams] = useState<ChatParams>({ temperature: 0.7, top_p: 0.95, max_tokens: 2048 });
  const [input, setInput] = useState("");
  const [images, setImages] = useState<PendingImage[]>([]);
  const [live, setLive] = useState<LiveMeta | null>(null);

  const active = conversations.find((c) => c.id === activeId) ?? null;
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const nearBottomRef = useRef(true);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!activeId && conversations.length > 0) setActiveId(conversations[0].id);
  }, [activeId, conversations]);

  useEffect(() => {
    const timer = window.setTimeout(() => saveConversations(conversations), 500);
    return () => window.clearTimeout(timer);
  }, [conversations]);

  useEffect(() => {
    const apply = () => {
      const draft = consumeComposerDraft();
      if (draft) { setInput(draft); taRef.current?.focus(); }
    };
    apply();
    window.addEventListener("rog-chat-draft", apply);
    return () => window.removeEventListener("rog-chat-draft", apply);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [conversations, live]);

  const patchConversation = (id: string, patch: (c: Conversation) => Conversation) =>
    setConversations((prev) => prev.map((c) => (c.id === id ? patch(c) : c)));

  const newConversation = () => {
    const conv = createConversation(model);
    setConversations((prev) => [conv, ...prev].slice(0, MAX_CONVERSATIONS));
    setActiveId(conv.id);
    setMobileSidebar(false);
  };

  const deleteConversation = (id: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (id === activeId) setActiveId(null);
  };

  const setModelParam = (id: string) => {
    setSearchParams((prev) => { const next = new URLSearchParams(prev); next.set("model", id); return next; }, { replace: true });
  };

  const startStream = async (convId: string, systemPrompt: string, history: StoredMessage[], asstId: string) => {
    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = Date.now();
    const meta: LiveMeta = { msgId: asstId, tokens: 0 };
    let fullText = "";
    let reasoningBuf = "";
    let usage: { prompt?: number; completion?: number } = {};
    setLive(meta);
    const appendToMessage = (fn: (m: StoredMessage) => StoredMessage) =>
      patchConversation(convId, (c) => ({ ...c, updatedAt: Date.now(), messages: c.messages.map((m) => (m.id === asstId ? fn(m) : m)) }));
    const body: Record<string, unknown> = {
      model,
      messages: buildApiMessages(systemPrompt, history),
      stream: true,
      stream_options: { include_usage: true },
      temperature: params.temperature,
      top_p: params.top_p,
    };
    if (params.max_tokens > 0) body.max_tokens = params.max_tokens;
    try {
      await streamChatCompletions(body, controller.signal, (ev) => {
        if (ev.kind === "delta") {
          if (meta.ttftMs == null && ev.content) meta.ttftMs = Date.now() - startedAt;
          fullText += ev.content;
          reasoningBuf += ev.reasoning;
          meta.tokens = usage.completion ?? estimateTokens(fullText);
          const elapsed = meta.ttftMs != null ? (Date.now() - startedAt - meta.ttftMs) / 1000 : 0;
          if (elapsed > 0.2) meta.tps = meta.tokens / elapsed;
          setLive({ ...meta });
          appendToMessage((m) => ({ ...m, text: m.text + ev.content, reasoning: reasoningBuf || undefined }));
        } else {
          if (ev.usage?.prompt_tokens != null) usage.prompt = ev.usage.prompt_tokens;
          if (ev.usage?.completion_tokens != null) usage.completion = ev.usage.completion_tokens;
          if (ev.timings?.predicted_per_second) meta.tps = ev.timings.predicted_per_second;
        }
      });
    } catch (err) {
      const aborted = (err as Error)?.name === "AbortError";
      appendToMessage((m) => ({ ...m, error: aborted ? undefined : (err as Error).message || "请求失败" }));
      if (!aborted) pushToast({ type: "error", title: "对话请求失败", description: (err as Error).message });
    } finally {
      const parsed = parseThinkBlocks(fullText);
      appendToMessage((m) => ({
        ...m,
        text: parsed.content,
        reasoning: [reasoningBuf, parsed.reasoning].filter(Boolean).join("\n\n") || undefined,
        stats: {
          ttftMs: meta.ttftMs,
          tps: meta.tps,
          promptTokens: usage.prompt,
          completionTokens: usage.completion ?? meta.tokens,
          durationMs: Date.now() - startedAt,
        },
      }));
      setLive(null);
      abortRef.current = null;
    }
  };

  const send = () => {
    const text = input.trim();
    if (live || (!text && images.length === 0)) return;
    const conv = active ?? createConversation(model);
    if (!active) {
      setConversations((prev) => [conv, ...prev].slice(0, MAX_CONVERSATIONS));
      setActiveId(conv.id);
    }
    const userMsg: StoredMessage = { id: newId(), role: "user", text, images: images.length ? images.map((i) => i.dataUrl) : undefined };
    const asstId = newId();
    const history = conv.messages;
    patchConversation(conv.id, (c) => ({
      ...c,
      title: c.messages.length === 0 ? titleFromText(text || "图片消息") : c.title,
      updatedAt: Date.now(),
      messages: [...c.messages, userMsg, { id: asstId, role: "assistant", text: "" }],
    }));
    setInput("");
    setImages([]);
    void startStream(conv.id, conv.systemPrompt, history, asstId);
  };

  const regenerate = () => {
    if (!active || live) return;
    let lastUser = -1;
    for (let i = active.messages.length - 1; i >= 0; i--) {
      if (active.messages[i].role === "user") { lastUser = i; break; }
    }
    if (lastUser < 0) return;
    const history = active.messages.slice(0, lastUser + 1);
    const asstId = newId();
    patchConversation(active.id, (c) => ({ ...c, updatedAt: Date.now(), messages: [...history, { id: asstId, role: "assistant", text: "" }] }));
    void startStream(active.id, active.systemPrompt, history, asstId);
  };

  const copyText = (text: string) => {
    if (!text) return;
    void navigator.clipboard.writeText(text).then(
      () => pushToast({ type: "success", title: "已复制到剪贴板" }),
      () => pushToast({ type: "error", title: "复制失败" }),
    );
  };

  const sidebar = (
    <SidebarPanel
      conversations={conversations}
      activeId={activeId}
      onSelect={(id) => { setActiveId(id); setMobileSidebar(false); }}
      onNew={newConversation}
      onDelete={deleteConversation}
    />
  );

  return (
    <div className="flex h-full w-full min-h-0">
      <aside className={cn("hidden md:block shrink-0 border-r border-border bg-sidebar transition-all duration-200 overflow-hidden", desktopCollapsed ? "w-0" : "w-[240px]")}>
        {sidebar}
      </aside>
      {mobileSidebar && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileSidebar(false)} />
          <aside className="relative w-[280px] max-w-[82vw] h-full bg-sidebar border-r border-sidebar-border">{sidebar}</aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <div className="relative h-12 shrink-0 border-b border-border flex items-center gap-2 px-3">
          <button onClick={() => setDesktopCollapsed((v) => !v)} aria-label="折叠历史栏" className="hidden md:inline-flex p-1.5 rounded-lg hover:bg-muted text-muted-foreground">
            <PanelLeft className="h-4 w-4" />
          </button>
          <button onClick={() => setMobileSidebar(true)} aria-label="打开历史栏" className="md:hidden p-1.5 rounded-lg hover:bg-muted text-muted-foreground">
            <PanelLeft className="h-4 w-4" />
          </button>
          <ModelPicker models={chatModels} value={model} onSelect={setModelParam} />
          <button
            onClick={() => setDrawerOpen(true)}
            className={cn(
              "ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs transition-colors",
              drawerOpen ? "border-primary/40 text-primary" : "border-border text-muted-foreground hover:text-foreground hover:border-border-strong",
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" /> 参数
          </button>
        </div>

        <div
          ref={scrollRef}
          onScroll={(e) => { const el = e.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }}
          className="flex-1 overflow-y-auto min-h-0"
        >
          {!active || active.messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center px-6">
              <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                <MessageSquare className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-foreground">开始一段新对话</p>
              <p className="text-xs text-subtle-foreground max-w-sm">支持 Markdown、KaTeX 公式、代码高亮与深度思考折叠；可粘贴图片进行视觉问答。</p>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto w-full px-3 sm:px-5 py-5 space-y-5">
              {active.messages.map((m) => (
                <MessageBubble
                  key={m.id}
                  msg={m}
                  live={live?.msgId === m.id ? live : undefined}
                  isStreaming={live?.msgId === m.id}
                  onCopy={copyText}
                  onRegenerate={regenerate}
                />
              ))}
            </div>
          )}
        </div>

        <Composer
          model={model}
          input={input}
          onInput={setInput}
          images={images}
          onImages={setImages}
          streaming={live != null}
          onSend={send}
          onStop={() => abortRef.current?.abort()}
          taRef={taRef}
        />
      </div>

      <ParamsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        params={params}
        onParams={setParams}
        systemPrompt={active ? active.systemPrompt : null}
        onSystemPrompt={(value) => active && patchConversation(active.id, (c) => ({ ...c, systemPrompt: value }))}
      />
    </div>
  );
}