import { get, writable } from "svelte/store";
import { persistentStore } from "./persistent";

export type PlaygroundTab = "chat" | "images" | "speech" | "audio" | "realtime" | "rerank" | "concurrency";

export const playgroundTabs: { id: PlaygroundTab; label: string }[] = [
  { id: "chat", label: "对话" },
  { id: "images", label: "图像" },
  { id: "speech", label: "语音合成" },
  { id: "audio", label: "语音转写" },
  { id: "realtime", label: "实时对话" },
  { id: "rerank", label: "重排" },
  { id: "concurrency", label: "并发压测" },
];

export const selectedPlaygroundTab = persistentStore<PlaygroundTab>("playground-selected-tab", "chat");

/** True when a query parameter names a tab that still exists. */
export function isPlaygroundTab(value: string | null): value is PlaygroundTab {
  return value !== null && playgroundTabs.some((tab) => tab.id === value);
}

/**
 * A `?model=` deep link waiting to be consumed by the requested tab's
 * ModelSelector. All tab components stay mounted, so a revision identifies
 * each request and a selector applies it only once its model list contains the
 * id. This does not persist anything itself; the existing per-tab model keys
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
 * Drop a stored tab that no longer exists.
 *
 * "docs" was a tab here until Help became its own page. A browser that last
 * left the Playground on it would select a tab with nothing behind it: every
 * panel hidden, and a header reading "Playground /".
 */
export function resetUnknownPlaygroundTab(): void {
  if (!isPlaygroundTab(get(selectedPlaygroundTab))) {
    selectedPlaygroundTab.set(playgroundTabs[0].id);
  }
}

resetUnknownPlaygroundTab();
