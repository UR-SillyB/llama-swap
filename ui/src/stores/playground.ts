import { get, writable } from "svelte/store";
import { persistentStore } from "./persistent";

export type PlaygroundTab = "chat" | "speech" | "audio" | "realtime" | "docs";

export const playgroundTabs: { id: PlaygroundTab; label: string }[] = [
  { id: "chat", label: "AI 对话" },
  { id: "speech", label: "语音合成" },
  { id: "audio", label: "语音转写" },
  { id: "realtime", label: "实时语音" },
  { id: "docs", label: "文档问答助手" },
];

export const selectedPlaygroundTab = persistentStore<PlaygroundTab>("playground-selected-tab", "chat");

/** Query values that moved to 运维控制台 › 接入与调试 › 开发调试台. */
export const migratedPlaygroundTools: Record<string, "rerank" | "concurrency" | "image"> = {
  rerank: "rerank",
  concurrency: "concurrency",
  images: "image",
};

/** True when a query parameter names a tab that still exists in this space. */
export function isPlaygroundTab(value: string | null): value is PlaygroundTab {
  return value !== null && playgroundTabs.some((tab) => tab.id === value);
}

/** True when a query parameter names a developer tool that moved out of here. */
export function migratedPlaygroundTool(value: string | null): "rerank" | "concurrency" | "image" | null {
  return value !== null ? migratedPlaygroundTools[value] ?? null : null;
}

/**
 * A `?model=` deep link waiting to be consumed by the requested mode's
 * ModelSelector. All mode components stay mounted, so a revision identifies
 * each request and a selector applies it only once its model list contains the
 * id. This does not persist anything itself; the existing per-mode model keys
 * remain the source of truth after selection.
 */
export interface PlaygroundModelRequest {
  tab: PlaygroundTab;
  model: string;
  revision: number;
}

export const playgroundModelRequest = writable<PlaygroundModelRequest | null>(null);
let modelRequestRevision = 0;

export function requestPlaygroundModel(tab: PlaygroundTab, model: string): void {
  if (!model) return;
  modelRequestRevision++;
  playgroundModelRequest.set({ tab, model, revision: modelRequestRevision });
}

/**
 * Drop a stored mode that no longer exists. Developer tools keep their own
 * URLs, so a legacy value falls back to the everyday chat mode.
 */
export function resetUnknownPlaygroundTab(): void {
  if (!isPlaygroundTab(get(selectedPlaygroundTab))) {
    selectedPlaygroundTab.set(playgroundTabs[0].id);
  }
}

resetUnknownPlaygroundTab();