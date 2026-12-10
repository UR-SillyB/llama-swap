import type { Model } from "@/lib/types";

export interface MessageStats {
  ttftMs?: number;
  tps?: number;
  promptTokens?: number;
  completionTokens?: number;
  durationMs?: number;
}

export interface StoredMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  images?: string[];
  reasoning?: string;
  stats?: MessageStats;
  error?: string;
}

export interface Conversation {
  id: string;
  title: string;
  model: string;
  updatedAt: number;
  messages: StoredMessage[];
  systemPrompt: string;
}

const STORAGE_KEY = "rog-chat-conversations-v1";
const DRAFT_KEY = "rog-chat-composer-draft";
export const MAX_CONVERSATIONS = 40;

export function newId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c): c is Conversation =>
          !!c && typeof c === "object" && typeof (c as Conversation).id === "string" && Array.isArray((c as Conversation).messages),
      )
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, MAX_CONVERSATIONS);
  } catch {
    return [];
  }
}

export function saveConversations(list: Conversation[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_CONVERSATIONS)));
  } catch {
    // storage full / unavailable — keep working in memory
  }
}

export function createConversation(model: string): Conversation {
  return { id: newId(), title: "新对话", model, updatedAt: Date.now(), messages: [], systemPrompt: "" };
}

export function titleFromText(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "新对话";
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}

export function setComposerDraft(text: string): void {
  try {
    localStorage.setItem(DRAFT_KEY, text);
  } catch {}
}

export function consumeComposerDraft(): string {
  try {
    const text = localStorage.getItem(DRAFT_KEY) ?? "";
    if (text) localStorage.removeItem(DRAFT_KEY);
    return text;
  } catch {
    return "";
  }
}

/** Split inline <think>…</think> blocks out of raw model output (unclosed blocks count as reasoning while streaming). */
export function parseThinkBlocks(raw: string): { reasoning: string; content: string } {
  const parts: string[] = [];
  const content = (raw ?? "")
    .replace(/<think>([\s\S]*?)(?:<\/think>|$)/gi, (_, inner: string) => {
      parts.push(inner);
      return "";
    })
    .replace(/^[ \t]*\n/, "")
    .replace(/\n{3,}/g, "\n\n");
  return { reasoning: parts.join("\n\n").trim(), content: content.trim() };
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/;

/** Rough token estimate for live tok/s before the server reports real usage. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (const ch of text) if (CJK_RE.test(ch)) cjk += 1;
  return Math.max(1, cjk + Math.ceil((text.length - cjk) / 4));
}

/** Chat/LLM models: exclude embeddings, rerankers, audio and image-generation backends. */
export function isChatModel(m: Model): boolean {
  if (m.playgroundType && m.playgroundType !== "model") return false;
  const c = m.capabilities;
  if (!c) return true;
  return !(c.embeddings || c.reranker || c.audio_speech || c.audio_transcriptions || c.image_generation || c.image_to_image);
}

export function detectModels(models: Model[], capability: "audio_speech" | "audio_transcriptions", idPattern: RegExp, fallback: string[]): string[] {
  const hits = models
    .filter((m) => !m.unlisted && (m.capabilities?.[capability] || idPattern.test(m.id)))
    .map((m) => m.id);
  return hits.length > 0 ? Array.from(new Set(hits)) : fallback;
}

export interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface ChatTimings {
  prompt_ms?: number;
  predicted_ms?: number;
  prompt_per_second?: number;
  predicted_per_second?: number;
}

export type ChatStreamEvent =
  | { kind: "delta"; content: string; reasoning: string }
  | { kind: "usage"; usage?: ChatUsage; timings?: ChatTimings };

/** Stream POST /v1/chat/completions and emit SSE deltas; falls back to a single JSON payload when the server does not stream. */
export async function streamChatCompletions(
  body: Record<string, unknown>,
  signal: AbortSignal,
  onEvent: (ev: ChatStreamEvent) => void,
): Promise<void> {
  const res = await fetch("/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    let msg = `请求失败 (HTTP ${res.status})`;
    try {
      const data = await res.json();
      msg = data?.error?.message ?? data?.error ?? msg;
    } catch {
      try {
        const text = await res.text();
        if (text) msg = text.slice(0, 200);
      } catch {}
    }
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    const json = await res.json();
    const message = json?.choices?.[0]?.message ?? {};
    onEvent({ kind: "delta", content: message.content ?? "", reasoning: message.reasoning_content ?? "" });
    onEvent({ kind: "usage", usage: json?.usage, timings: json?.timings });
    return;
  }
  if (!res.body) throw new Error("响应不支持流式读取");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  while (!finished) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    let nl = buffer.indexOf("\n");
    while (nl >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      nl = buffer.indexOf("\n");
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") {
        finished = true;
        break;
      }
      try {
        const json = JSON.parse(payload);
        const delta = json?.choices?.[0]?.delta ?? {};
        if (delta.content || delta.reasoning_content) {
          onEvent({ kind: "delta", content: delta.content ?? "", reasoning: delta.reasoning_content ?? "" });
        }
        if (json?.usage || json?.timings) {
          onEvent({ kind: "usage", usage: json.usage, timings: json.timings });
        }
      } catch {
        // skip malformed chunk
      }
    }
  }
}