import { writable, type Readable, type Writable } from "svelte/store";
import type { APIEventEnvelope, LogData, LogSource } from "../lib/types";
import { apiUrl } from "../lib/apiPath";
import { pageVisible } from "./visibility";

const LOG_LENGTH_LIMIT = 1024 * 100; /* 100KB of log data */
const HIDDEN_DISCONNECT_MS = 60_000;

export const proxyLogs = writable<string>("");
export const upstreamLogs = writable<string>("");
export const httpLogs = writable<string>("");

/** State of the page's log SSE, separate from the global /api/events state. */
export const logConnectionState = writable<"connected" | "connecting" | "disconnected">(
  "disconnected",
);

const logStores: Record<LogSource, Writable<string>> = {
  proxy: proxyLogs,
  upstream: upstreamLogs,
  http: httpLogs,
};

function appendLog(newData: string, store: Writable<string>): void {
  store.update((prev) => {
    const updatedLog = prev + newData;
    return updatedLog.length > LOG_LENGTH_LIMIT ? updatedLog.slice(-LOG_LENGTH_LIMIT) : updatedLog;
  });
}

export function handleLogEventMessage(data: string): void {
  const message = JSON.parse(data) as APIEventEnvelope;
  if (message.type !== "logData") return;
  const logData = JSON.parse(message.data) as LogData;
  const store = logStores[logData.source];
  if (store) appendLog(logData.data, store);
}

interface LogStreamOptions {
  /** Test seam; production uses the shared document visibility store. */
  visibility?: Readable<boolean>;
  /** Test seam; production closes a hidden tab's stream after 60 seconds. */
  hiddenDisconnectMs?: number;
}

/**
 * Stream the given log sources from GET /api/events/logs into their stores
 * (proxyLogs, upstreamLogs, httpLogs). The server sends each stream's history
 * first, so the stores are cleared whenever the connection (re)opens. Errors
 * retry with exponential backoff. After 60 seconds hidden, the connection is
 * closed without discarding the displayed tail; becoming visible reconnects
 * immediately and the history replay replaces that stale tail.
 *
 * The returned cleanup is synchronous and cancels retries, visibility timers
 * and the socket, so rapid view switches cannot leave overlapping connections.
 */
export function connectLogStreams(sources: LogSource[], options: LogStreamOptions = {}): () => void {
  const query = new URLSearchParams();
  for (const source of sources) query.append("stream", source);
  const url = `/api/events/logs?${query}`;
  const clear = () => sources.forEach((source) => logStores[source].set(""));
  const visibility = options.visibility ?? pageVisible;
  const hiddenDisconnectMs = options.hiddenDisconnectMs ?? HIDDEN_DISCONNECT_MS;

  let eventSource: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
  let retryCount = 0;
  let closed = false;
  let visible = true;
  const initialDelay = 1000; // 1 second

  const clearRetry = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  };

  const clearHiddenTimer = () => {
    if (hiddenTimer) clearTimeout(hiddenTimer);
    hiddenTimer = null;
  };

  const closeSocket = () => {
    eventSource?.close();
    eventSource = null;
    clearRetry();
  };

  const connect = () => {
    if (closed || !visible || eventSource) return;
    clearRetry();
    logConnectionState.set("connecting");
    const source = new EventSource(apiUrl(url));
    eventSource = source;

    source.onopen = () => {
      if (closed || eventSource !== source) return;
      clear();
      retryCount = 0;
      logConnectionState.set("connected");
    };

    source.onmessage = (event: MessageEvent) => {
      if (closed || eventSource !== source) return;
      try {
        handleLogEventMessage(event.data);
      } catch (err) {
        console.error(event.data, err);
      }
    };

    source.onerror = () => {
      if (eventSource !== source) return;
      source.close();
      eventSource = null;
      if (closed) return;
      logConnectionState.set("disconnected");
      if (!visible) return;
      retryCount++;
      const delay = Math.min(initialDelay * Math.pow(2, retryCount - 1), 5000);
      clearRetry();
      retryTimer = setTimeout(connect, delay);
    };
  };

  const unsubscribeVisibility = visibility.subscribe((nextVisible) => {
    visible = nextVisible;
    clearHiddenTimer();

    if (!visible) {
      // Keep the existing tail visible during a short detour to another tab.
      hiddenTimer = setTimeout(() => {
        hiddenTimer = null;
        if (closed || visible) return;
        closeSocket();
        logConnectionState.set("disconnected");
      }, hiddenDisconnectMs);
      return;
    }

    // Initial subscription and every visible transition share this path. The
    // eventSource guard makes the initial call and rapid changes idempotent.
    if (!eventSource) {
      retryCount = 0;
      connect();
    }
  });

  return () => {
    closed = true;
    unsubscribeVisibility();
    clearRetry();
    clearHiddenTimer();
    closeSocket();
    clear();
    logConnectionState.set("disconnected");
  };
}
