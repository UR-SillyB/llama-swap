import { writable } from "svelte/store";
import type { Readable, Writable } from "svelte/store";
import { pageVisible } from "../stores/visibility";

/**
 * Cached resource state. `loading` is true only while there is no data yet
 * (first load shows a skeleton); `refreshing` is true while a fetch runs with
 * data already on screen. A refresh never clears the old data, and a failed
 * refresh only sets `error`.
 */
export interface ResourceState<T> {
  data?: T;
  error?: Error;
  loading: boolean;
  refreshing: boolean;
}

export interface ResourceOptions {
  /** Skip refetching on subscribe while the cached data is younger than this (default 0 = always refetch). */
  staleMs?: number;
  /** Poll interval in ms; 0 disables polling (default). */
  pollMs?: number;
  /** Stop polling while the page is hidden (default true). */
  pauseWhenHidden?: boolean;
}

/**
 * A cached, deduplicated fetch. Create it at the top level of a component's
 * `<script>` and let Svelte's `$resource` auto-subscription drive the
 * lifecycle: subscribing activates the entry (fetch if stale, start polling),
 * the last unsubscribe stops polling and aborts the in-flight request. No
 * fetches happen inside reactive effects.
 */
export type Resource<T> = Readable<ResourceState<T>> & {
  /**
   * Fetch now. `force` bypasses `staleMs`; without it the call is a no-op
   * while the data is young. Concurrent calls join the in-flight request and
   * resolve when it settles; the promise never rejects, failures land in the
   * store's `error`.
   */
  refresh(force?: boolean): Promise<void>;
};

interface Entry<T> {
  store: Writable<ResourceState<T>>;
  // Options and fetcher come from the first createResource for the key;
  // later instances for the same key share the cache and its settings.
  fetcher: (signal: AbortSignal) => Promise<T>;
  staleMs: number;
  pollMs: number;
  pauseWhenHidden: boolean;
  subscribers: number;
  /** refresh() calls awaiting the current request; they must not be aborted away. */
  waiters: number;
  data: T | undefined;
  fetchedAt: number;
  fetching: Promise<void> | null;
  controller: AbortController | null;
  pollTimer: ReturnType<typeof setInterval> | null;
  stopVisible: (() => void) | null;
}

// Module-level cache: data survives component unmounts and is shared by key.
const cache = new Map<string, Entry<unknown>>();

function getEntry<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, opts?: ResourceOptions): Entry<T> {
  const existing = cache.get(key) as Entry<T> | undefined;
  if (existing) return existing;
  const entry: Entry<T> = {
    store: writable<ResourceState<T>>({ data: undefined, error: undefined, loading: false, refreshing: false }),
    fetcher,
    staleMs: opts?.staleMs ?? 0,
    pollMs: opts?.pollMs ?? 0,
    pauseWhenHidden: opts?.pauseWhenHidden ?? true,
    subscribers: 0,
    waiters: 0,
    data: undefined,
    fetchedAt: 0,
    fetching: null,
    controller: null,
    pollTimer: null,
    stopVisible: null,
  };
  cache.set(key, entry as Entry<unknown>);
  return entry;
}

function isStale<T>(entry: Entry<T>, now: number = Date.now()): boolean {
  if (entry.data === undefined) return true;
  return now - entry.fetchedAt >= entry.staleMs;
}

function startFetch<T>(entry: Entry<T>): Promise<void> {
  if (entry.fetching) return entry.fetching; // dedupe: join the running request
  const controller = new AbortController();
  entry.controller = controller;
  entry.store.update((state) => ({
    ...state,
    loading: state.data === undefined,
    refreshing: state.data !== undefined,
  }));
  entry.fetching = runFetch(entry, controller);
  return entry.fetching;
}

async function runFetch<T>(entry: Entry<T>, controller: AbortController): Promise<void> {
  try {
    const data = await entry.fetcher(controller.signal);
    if (entry.controller !== controller) return; // a newer request took over
    entry.data = data;
    entry.fetchedAt = Date.now();
    entry.store.set({ data, error: undefined, loading: false, refreshing: false });
  } catch (error) {
    if (entry.controller !== controller) return;
    if (controller.signal.aborted) {
      // Cancelled on purpose because nobody is listening anymore: not an
      // error, and whatever data was on screen stays cached.
      entry.store.update((state) => ({ ...state, loading: false, refreshing: false }));
    } else {
      entry.store.update((state) => ({ ...state, error: asError(error), loading: false, refreshing: false }));
    }
  } finally {
    if (entry.controller === controller) {
      entry.controller = null;
      entry.fetching = null;
    }
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function startPolling<T>(entry: Entry<T>): void {
  if (entry.pollMs > 0 && entry.pollTimer === null) {
    entry.pollTimer = setInterval(() => void startFetch(entry), entry.pollMs);
  }
}

function stopPolling<T>(entry: Entry<T>): void {
  if (entry.pollTimer !== null) {
    clearInterval(entry.pollTimer);
    entry.pollTimer = null;
  }
}

function onVisible<T>(entry: Entry<T>): void {
  startPolling(entry);
  // Exactly one catch-up request for polls missed while hidden; joins any
  // request that is already running.
  if (entry.pollMs > 0 && Date.now() - entry.fetchedAt >= entry.pollMs) void startFetch(entry);
}

function activate<T>(entry: Entry<T>): void {
  if (isStale(entry)) void startFetch(entry);
  if (entry.pollMs > 0) {
    if (entry.pauseWhenHidden) {
      // The callback fires immediately with the current visibility, which
      // starts polling and runs the catch-up check for polls missed while
      // nobody was subscribed.
      entry.stopVisible = pageVisible.subscribe((visible) => {
        if (visible) onVisible(entry);
        else stopPolling(entry);
      });
    } else {
      startPolling(entry);
    }
  }
}

function deactivate<T>(entry: Entry<T>): void {
  stopPolling(entry);
  entry.stopVisible?.();
  entry.stopVisible = null;
  // Last one out aborts the request — unless someone still awaits it through
  // refresh(); their promise deserves the real result.
  if (entry.controller !== null && entry.waiters === 0) {
    // Detach the entry before the aborted request settles, so a subscriber
    // arriving in between starts a fresh request instead of joining one that
    // is already doomed. runFetch discards that request's outcome because it
    // no longer owns the entry.
    const controller = entry.controller;
    entry.controller = null;
    entry.fetching = null;
    controller.abort();
    entry.store.update((state) => ({ ...state, loading: false, refreshing: false }));
  }
}

function attach<T>(entry: Entry<T>): void {
  entry.subscribers++;
  if (entry.subscribers === 1) activate(entry);
}

function detach<T>(entry: Entry<T>): void {
  entry.subscribers--;
  if (entry.subscribers === 0) deactivate(entry);
}

export function createResource<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  opts?: ResourceOptions,
): Resource<T> {
  const entry = getEntry(key, fetcher, opts);
  return {
    subscribe(run) {
      const unsubscribeStore = entry.store.subscribe(run);
      attach(entry);
      let unsubscribed = false;
      return () => {
        if (unsubscribed) return;
        unsubscribed = true;
        unsubscribeStore();
        detach(entry);
      };
    },
    refresh(force = false) {
      if (!force && !isStale(entry)) return Promise.resolve();
      entry.waiters++;
      return startFetch(entry).finally(() => {
        entry.waiters--;
      });
    },
  };
}
