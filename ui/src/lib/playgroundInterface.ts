import { get, writable, type Writable } from "svelte/store";
import { persistentStore } from "../stores/persistent";
import type { PlaygroundModelRequest, PlaygroundTab } from "../stores/playground";
import type { ModelMatcher, ModelOption } from "./modelUtils";

export interface PlaygroundInterface {
  /** Persisted selected-model id for this interface. */
  selectedModel: Writable<string>;
  /** True while a request is in flight. Shared with the global activity store. */
  busy: Writable<boolean>;
  /** Last error message, or null. Cleared at the start of each run. */
  error: Writable<string | null>;
  /** Run an async task with abort-controller setup, AbortError swallowing and busy/error handling. */
  run: (task: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  /** Abort the in-flight task, if any. */
  cancel: () => void;
}

/**
 * Shared state + lifecycle for a playground interface (model selection,
 * busy/error tracking, abort handling). `busy` is the interface's entry in the
 * global playground activity store so the sidebar indicator stays in sync.
 */
export function createPlaygroundInterface(
  storageKey: string,
  busy: Writable<boolean>
): PlaygroundInterface {
  const selectedModel = persistentStore<string>(storageKey, "");
  const error = writable<string | null>(null);
  let abort: AbortController | null = null;

  async function run(task: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (get(busy)) return;
    busy.set(true);
    error.set(null);
    abort = new AbortController();
    try {
      await task(abort.signal);
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        error.set(err instanceof Error ? err.message : "发生未知错误");
      }
    } finally {
      busy.set(false);
      abort = null;
    }
  }

  function cancel(): void {
    abort?.abort();
  }

  return { selectedModel, busy, error, run, cancel };
}

/**
 * The matcher each single-model tab passes to ModelSelector. Keeping these in
 * one place lets the selector recognize which deep-linked request it owns
 * without adding props to the colour-only interface components.
 */
export const PLAYGROUND_TAB_MATCHERS: Record<Exclude<PlaygroundTab, "concurrency">, ModelMatcher> = {
  chat: { inputModalities: ["text", "image"], outputModalities: ["text"] },
  images: { outputModalities: ["image"] },
  speech: { inputModalities: ["text"], outputModalities: ["audio"] },
  audio: { inputModalities: ["audio"], outputModalities: ["text"] },
  realtime: { inputModalities: ["audio"], outputModalities: ["audio"] },
  rerank: { capabilities: ["reranker"] },
};

function sameList(a: string[] | undefined, b: string[] | undefined): boolean {
  const left = a ?? [];
  const right = b ?? [];
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameMatcher(a: ModelMatcher | undefined, b: ModelMatcher): boolean {
  return (
    sameList(a?.capabilities, b.capabilities) &&
    sameList(a?.inputModalities, b.inputModalities) &&
    sameList(a?.outputModalities, b.outputModalities) &&
    (a?.matchAny ?? false) === (b.matchAny ?? false)
  );
}

/** The tab whose ModelSelector uses this exact capability matcher. */
export function playgroundTabForMatcher(matcher: ModelMatcher | undefined): PlaygroundTab | null {
  for (const [tab, candidate] of Object.entries(PLAYGROUND_TAB_MATCHERS) as [
    Exclude<PlaygroundTab, "concurrency">,
    ModelMatcher,
  ][]) {
    if (sameMatcher(matcher, candidate)) return tab;
  }
  return null;
}

/**
 * Resolve a `?model=` request for one ModelSelector.
 *
 * Eligibility means the id is one of the options that selector can actually
 * choose (including aliases, profiles and selectors), not merely that it sits
 * in the matcher's preferred group. This deliberately accepts models whose
 * upstream does not report capabilities, such as the fake development models.
 * The concurrency tab has a request list rather than one selected model, so it
 * has no selector target. `null` leaves the persisted selection untouched.
 */
export function requestedModelForSelector(
  request: PlaygroundModelRequest | null,
  matcher: ModelMatcher | undefined,
  options: ModelOption[],
): string | null {
  if (!request || playgroundTabForMatcher(matcher) !== request.tab) return null;
  return options.some((option) => option.value === request.model) ? request.model : null;
}
