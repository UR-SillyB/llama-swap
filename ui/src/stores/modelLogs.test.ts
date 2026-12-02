import { get, writable, type Readable } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryDelayMs, streamModelLog } from "./modelLogs";

const encoder = new TextEncoder();

interface FakeResponse {
  ok: boolean;
  status: number;
  body: ReadableStream<Uint8Array> | null;
}

/** A body that emits the given chunks then closes. */
function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

/** A body that emits chunks, then errors after `errorAfter` chunks. The
 * error lands on a later macrotask so queued chunks stay readable (error()
 * would otherwise discard them). */
function erroringStream(chunks: string[], errorAfter: number): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk, i) => {
        if (i >= errorAfter) return;
        controller.enqueue(encoder.encode(chunk));
      });
      setTimeout(() => controller.error(new Error("stream failed")), 0);
    },
  });
}

/** A body that never emits and never closes: read() pends until abort. */
function hangingStream(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start() {
      // never enqueues, never closes
    },
  });
}

describe("retryDelayMs", () => {
  it("backs off exponentially and caps at 5s", () => {
    expect(retryDelayMs(1)).toBe(1000);
    expect(retryDelayMs(2)).toBe(2000);
    expect(retryDelayMs(3)).toBe(4000);
    expect(retryDelayMs(4)).toBe(5000);
    expect(retryDelayMs(10)).toBe(5000);
  });
});

describe("streamModelLog", () => {
  let fetchCalls: { url: string; signal: AbortSignal }[] = [];
  let visible: Readable<boolean> & { set(v: boolean): void };

  beforeEach(() => {
    vi.useFakeTimers();
    fetchCalls = [];
    const store = writable(true);
    visible = { subscribe: store.subscribe, set: (v) => store.set(v) };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function installFetch(impl: (call: number) => FakeResponse | Promise<FakeResponse>): void {
    let call = 0;
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
      const signal = init?.signal as AbortSignal;
      fetchCalls.push({ url: _url, signal });
      return Promise.resolve(impl(call++));
    });
  }

  /** Flush pending microtasks so an in-flight fetch/read settles. */
  async function settle(ticks = 1): Promise<void> {
    for (let i = 0; i < ticks; i++) await vi.advanceTimersByTimeAsync(0);
  }

  it("streams chunks into the store", async () => {
    installFetch(() => ({ ok: true, status: 200, body: streamOf(["a\n", "b\n"]) }));
    const store = streamModelLog("m1", { visible });
    const unsub = store.subscribe(() => {});
    await settle(3);
    expect(get(store)).toBe("a\nb\n");
    expect(fetchCalls[0].url).toContain("/logs/stream/m1");
    unsub();
    expect(get(store)).toBe("");
  });

  it("reconnects with backoff after a stream error and replays history", async () => {
    installFetch((call) =>
      call === 0
        ? { ok: true, status: 200, body: erroringStream(["first\n"], 1) }
        : { ok: true, status: 200, body: streamOf(["second\n"]) },
    );
    const store = streamModelLog("m1", { visible });
    const unsub = store.subscribe(() => {});
    await settle(3);
    expect(get(store)).toBe("first\n");
    expect(fetchCalls).toHaveLength(1);

    // First retry after 1s; the server replays history so the buffer resets.
    await vi.advanceTimersByTimeAsync(1000);
    await settle(3);
    expect(fetchCalls).toHaveLength(2);
    expect(get(store)).toBe("second\n");
    unsub();
  });

  it("grows the backoff on repeated failures", async () => {
    installFetch(() => ({ ok: false, status: 500, body: null }));
    const store = streamModelLog("m1", { visible });
    const unsub = store.subscribe(() => {});
    await settle(2);
    expect(fetchCalls).toHaveLength(1);
    expect(get(store)).toContain("HTTP 500");

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchCalls).toHaveLength(1); // not yet
    await vi.advanceTimersByTimeAsync(1);
    await settle(2);
    expect(fetchCalls).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchCalls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await settle(2);
    expect(fetchCalls).toHaveLength(3);
    unsub();
  });

  it("disconnects after 60s hidden and reconnects when visible again", async () => {
    installFetch(() => ({ ok: true, status: 200, body: hangingStream() }));
    const store = streamModelLog("m1", { visible });
    const unsub = store.subscribe(() => {});
    await settle(2);
    expect(fetchCalls).toHaveLength(1);

    visible.set(false);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetchCalls).toHaveLength(1); // still connected just under the limit
    await vi.advanceTimersByTimeAsync(1);
    await settle(2);
    expect(fetchCalls[0].signal.aborted).toBe(true); // dropped while hidden

    visible.set(true);
    await settle(2);
    expect(fetchCalls).toHaveLength(2); // reconnects immediately on return
    expect(fetchCalls[1].signal.aborted).toBe(false);
    unsub();
  });

  it("canceling the hide window by returning keeps the stream", async () => {
    installFetch(() => ({ ok: true, status: 200, body: hangingStream() }));
    const store = streamModelLog("m1", { visible });
    const unsub = store.subscribe(() => {});
    await settle(2);

    visible.set(false);
    await vi.advanceTimersByTimeAsync(30_000);
    visible.set(true); // back before 60s
    await settle(1);
    await vi.advanceTimersByTimeAsync(60_000);
    await settle(2);
    expect(fetchCalls).toHaveLength(1); // never disconnected
    expect(fetchCalls[0].signal.aborted).toBe(false);
    unsub();
  });

  it("aborts the stream and clears the store on unsubscribe", async () => {
    installFetch(() => ({ ok: true, status: 200, body: streamOf(["data\n"]) }));
    const store = streamModelLog("m1", { visible });
    const unsub = store.subscribe(() => {});
    await settle(3);
    expect(get(store)).toBe("data\n");
    unsub();
    expect(fetchCalls[0].signal.aborted).toBe(true);
    expect(get(store)).toBe("");
  });

  it("resubscribing opens a fresh stream", async () => {
    installFetch(() => ({ ok: true, status: 200, body: streamOf(["x\n"]) }));
    const store = streamModelLog("m1", { visible });
    let last = "";
    const unsub = store.subscribe((v) => (last = v));
    await settle(3);
    unsub();

    const unsub2 = store.subscribe((v) => (last = v));
    await settle(3);
    expect(fetchCalls).toHaveLength(2);
    expect(last).toBe("x\n");
    unsub2();
  });

  it("caps the buffer at 100KB", async () => {
    installFetch(() => ({
      ok: true,
      status: 200,
      body: streamOf(["a".repeat(100 * 1024), "END"]),
    }));
    const store = streamModelLog("m1", { visible });
    const unsub = store.subscribe(() => {});
    await settle(4);
    const log = get(store);
    expect(log.length).toBe(100 * 1024);
    expect(log.endsWith("END")).toBe(true);
    unsub();
  });
});
