import { writable, type Readable } from "svelte/store";
import { apiUrl } from "../lib/apiPath";
import { apiFetch } from "../lib/uiAuth";
import { pageVisible } from "./visibility";

const LOG_LENGTH_LIMIT = 1024 * 100; /* 100KB of log data */
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 5000;
/** Disconnect a stream after the page has been hidden this long. */
const HIDE_DISCONNECT_MS = 60_000;

/**
 * Reconnect backoff for the log stream: 1s, 2s, 4s, capped at 5s - the same
 * policy as stores/logs.ts.
 */
export function retryDelayMs(retryCount: number): number {
  return Math.min(RETRY_BASE_MS * Math.pow(2, retryCount - 1), RETRY_MAX_MS);
}

export interface StreamModelLogDeps {
  /** Fetch implementation; defaults to global fetch (tests inject a fake). */
  fetchImpl?: typeof fetch;
  /** Visibility source; defaults to the shared pageVisible store (tests inject one). */
  visible?: Readable<boolean>;
}

/**
 * Stream a model's log tail by opening a long-lived fetch to
 * GET /logs/stream/{modelId} and accumulating text into a store. The returned
 * store is Readable: callers never write to it.
 *
 * Lifecycle (ui-redesign 8.3, model detail log tab):
 * - The stream is opened on the first subscription and closed by the last
 *   unsubscribe, so callers connect it only while their tab is active.
 * - A stream that errors or ends (server restart, idle timeout) reconnects
 *   with exponential backoff; the server replays history on reconnect, so the
 *   buffer is cleared whenever the connection opens.
 * - While the page is hidden the stream stays open for 60 seconds, then is
 *   aborted; becoming visible again reconnects immediately.
 */
export function streamModelLog(modelId: string, deps: StreamModelLogDeps = {}): Readable<string> {
  const doFetch = deps.fetchImpl ?? apiFetch;
  const visible = deps.visible ?? pageVisible;
  const store = writable<string>("");

  let subscribers = 0;
  let controller: AbortController | null = null;
  let runId = 0; // invalidates the read loop of a superseded connection
  let retryCount = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let closedByHide = false;
  let stopVisible: (() => void) | null = null;

  function clearRetryTimer(): void {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function abortStream(): void {
    runId++;
    controller?.abort();
    controller = null;
  }

  function scheduleRetry(): void {
    if (subscribers === 0 || closedByHide) return;
    clearRetryTimer();
    const delay = retryDelayMs(++retryCount);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (subscribers === 0 || closedByHide) return;
      connect();
    }, delay);
  }

  function connect(): void {
    clearRetryTimer();
    abortStream();
    const id = runId;
    void run(id);
  }

  async function run(id: number): Promise<void> {
    controller = new AbortController();
    const signal = controller.signal;
    // Real fetch aborts the body stream on signal abort; the race below also
    // breaks a pending read for fetch implementations that do not.
    const aborted = new Promise<never>((_, reject) => {
      const abortError = () => reject(new DOMException("Aborted", "AbortError"));
      if (signal.aborted) abortError();
      else signal.addEventListener("abort", abortError, { once: true });
    });
    // The abort may land before Promise.race below attaches its handlers
    // (e.g. a superseded connection is aborted mid-headers); it is expected.
    aborted.catch(() => {});
    try {
      const res = await doFetch(apiUrl(`/logs/stream/${encodeURIComponent(modelId)}`), {
        method: "GET",
        signal,
      });
      if (id !== runId) return;
      if (!res.ok || !res.body) {
        store.set(`无法加载模型日志（HTTP ${res.status}），将持续重连…\n`);
        scheduleRetry();
        return;
      }
      // Connected (or reconnected): reset the backoff and the buffer, the
      // server sends the log history first.
      retryCount = 0;
      store.set("");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let acc = "";
      for (;;) {
        const result = await Promise.race([reader.read(), aborted]);
        if (id !== runId) return;
        if (result.done) break;
        acc += decoder.decode(result.value, { stream: true });
        if (acc.length > LOG_LENGTH_LIMIT) acc = acc.slice(-LOG_LENGTH_LIMIT);
        store.set(acc);
      }
      // The server closed the stream cleanly; keep tailing it.
      scheduleRetry();
    } catch (err) {
      if (id !== runId) return;
      if (err instanceof DOMException && err.name === "AbortError") return;
      scheduleRetry();
    }
  }

  function handleVisibility(vis: boolean): void {
    if (vis) {
      if (hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (closedByHide) {
        closedByHide = false;
        connect();
      }
      return;
    }
    if (hideTimer !== null || subscribers === 0) return;
    hideTimer = setTimeout(() => {
      hideTimer = null;
      if (subscribers === 0) return;
      // Hidden too long: drop the connection but keep the log on screen.
      closedByHide = true;
      abortStream();
    }, HIDE_DISCONNECT_MS);
  }

  function teardown(): void {
    abortStream();
    clearRetryTimer();
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    stopVisible?.();
    stopVisible = null;
    closedByHide = false;
    retryCount = 0;
    store.set("");
  }

  return {
    subscribe(sub: (value: string) => void): () => void {
      const unsubscribe = store.subscribe(sub);
      subscribers++;
      if (subscribers === 1) {
        stopVisible = visible.subscribe(handleVisibility);
        connect();
      }
      return () => {
        unsubscribe();
        subscribers--;
        if (subscribers === 0) teardown();
      };
    },
  };
}
