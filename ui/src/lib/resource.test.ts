import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createResource, type Resource, type ResourceState } from "./resource";

/** Same minimal document stand-in as in visibility.test.ts. */
class FakeDocument {
  visibilityState: "visible" | "hidden" = "visible";
  private listeners = new Set<() => void>();

  addEventListener(type: string, listener: () => void): void {
    if (type === "visibilitychange") this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    if (type === "visibilitychange") this.listeners.delete(listener);
  }

  change(state: "visible" | "hidden"): void {
    this.visibilityState = state;
    for (const listener of [...this.listeners]) listener();
  }
}

const fakeDocument = new FakeDocument();

beforeEach(() => {
  fakeDocument.visibilityState = "visible";
  vi.stubGlobal("document", fakeDocument);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Let store-update continuations of settled fetcher promises run. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function track<T>(resource: Resource<T>): { states: ResourceState<T>[]; unsubscribe: () => void } {
  const states: ResourceState<T>[] = [];
  const unsubscribe = resource.subscribe((state) => states.push({ ...state }));
  return { states, unsubscribe };
}

function last<T>(states: ResourceState<T>[]): ResourceState<T> {
  return states[states.length - 1];
}

describe("createResource", () => {
  it("loads on first subscribe with loading, then data", async () => {
    const gate = deferred<string>();
    const fetcher = vi.fn(() => gate.promise);
    const resource = createResource("first-load", fetcher);
    const tracked = track(resource);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(last(tracked.states)).toMatchObject({ data: undefined, error: undefined, loading: true, refreshing: false });

    gate.resolve("payload");
    await flush();
    expect(last(tracked.states)).toMatchObject({ data: "payload", error: undefined, loading: false, refreshing: false });

    tracked.unsubscribe();
  });

  it("dedupes concurrent requests for the same key", async () => {
    const gate = deferred<string>();
    const fetcher = vi.fn(() => gate.promise);
    const a = track(createResource("dedupe", fetcher, { staleMs: 60_000 }));
    const b = track(createResource("dedupe", fetcher, { staleMs: 60_000 }));

    expect(fetcher).toHaveBeenCalledTimes(1);

    // refresh() joins the request that is already running and resolves when
    // it settles.
    const refreshing = createResource("dedupe", fetcher, { staleMs: 60_000 }).refresh();
    expect(fetcher).toHaveBeenCalledTimes(1);

    gate.resolve("payload");
    await flush();
    await expect(refreshing).resolves.toBeUndefined();
    expect(last(a.states)).toMatchObject({ data: "payload", loading: false, refreshing: false });
    expect(last(b.states)).toMatchObject({ data: "payload", loading: false, refreshing: false });

    a.unsubscribe();
    b.unsubscribe();
  });

  it("serves cached data inside staleMs and refetches after it", async () => {
    vi.useFakeTimers();
    let call = 0;
    const responses = ["first", "second"];
    const fetcher = vi.fn(async () => responses[call++] ?? "extra");

    const first = track(createResource("stale", fetcher, { staleMs: 5_000 }));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(last(first.states).data).toBe("first");
    first.unsubscribe();

    // Re-entering the page inside the window: cached data, no request.
    const second = track(createResource("stale", fetcher, { staleMs: 5_000 }));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(last(second.states)).toMatchObject({ data: "first", loading: false, refreshing: false });
    second.unsubscribe();

    // After the window, subscribing refetches while showing the cached data.
    vi.advanceTimersByTime(5_001);
    const third = track(createResource("stale", fetcher, { staleMs: 5_000 }));
    expect(last(third.states)).toMatchObject({ data: "first", loading: false, refreshing: true });
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(last(third.states)).toMatchObject({ data: "second", loading: false, refreshing: false });
    third.unsubscribe();
  });

  it("makes refresh(true) bypass staleMs and plain refresh() a no-op inside the window", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => "data");
    const resource = createResource("force", fetcher, { staleMs: 60_000 });
    const tracked = track(resource);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);

    await resource.refresh(); // young data: no-op
    expect(fetcher).toHaveBeenCalledTimes(1);

    await resource.refresh(true); // forced: fetches
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(last(tracked.states)).toMatchObject({ data: "data", refreshing: false });

    tracked.unsubscribe();
  });

  it("polls while visible, pauses while hidden, and catches up once on visible", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => ({ at: Date.now() }));
    const resource = createResource("poll", fetcher, { pollMs: 1_000 });
    const tracked = track(resource);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1_000);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2);

    fakeDocument.change("hidden");
    vi.advanceTimersByTime(10_000);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2); // zero fetches while hidden

    fakeDocument.change("visible");
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(3); // exactly one catch-up

    vi.advanceTimersByTime(1_000);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(4); // polling resumed

    tracked.unsubscribe();
    vi.advanceTimersByTime(10_000);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(4); // unsubscribed: polling stopped
  });

  it("keeps polling while hidden when pauseWhenHidden is false", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => "tick");
    const resource = createResource("poll-no-pause", fetcher, { pollMs: 1_000, pauseWhenHidden: false });
    const tracked = track(resource);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);

    fakeDocument.change("hidden");
    vi.advanceTimersByTime(1_000);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1_000);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(3);

    tracked.unsubscribe();
  });

  it("aborts the in-flight request when the last subscriber leaves", async () => {
    const signals: AbortSignal[] = [];
    const settle: Array<{ resolve: (value: string) => void; reject: (reason?: unknown) => void }> = [];
    const fetcher = vi.fn(
      (signal: AbortSignal) =>
        new Promise<string>((resolve, reject) => {
          signals.push(signal);
          settle.push({ resolve, reject });
        }),
    );
    const tracked = track(createResource("abort", fetcher));
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    tracked.unsubscribe();
    expect(signals[0].aborted).toBe(true);

    // Reject like a real cancellation: no error is recorded and the next
    // subscriber gets a clean first load.
    settle[0].reject(new Error("aborted"));
    await flush();
    const second = track(createResource("abort", fetcher));
    expect(last(second.states)).toMatchObject({ data: undefined, error: undefined, loading: true });

    second.unsubscribe();
    expect(signals).toHaveLength(2);
    expect(signals[1].aborted).toBe(true); // still in flight, aborted on leave
  });

  it("starts a fresh request for a subscriber that arrives before the aborted one settles", async () => {
    const signals: AbortSignal[] = [];
    const settle: Array<{ resolve: (value: string) => void; reject: (reason?: unknown) => void }> = [];
    const fetcher = vi.fn(
      (signal: AbortSignal) =>
        new Promise<string>((resolve, reject) => {
          signals.push(signal);
          settle.push({ resolve, reject });
        }),
    );
    const first = track(createResource("abort-race", fetcher));
    first.unsubscribe(); // aborts request 0, whose promise is still pending

    // Svelte re-running an effect unsubscribes and subscribes again in the
    // same tick: the new subscriber must not join the doomed request.
    const second = track(createResource("abort-race", fetcher));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(last(second.states)).toMatchObject({ data: undefined, error: undefined, loading: true });

    // The aborted request settling late must not pass for the new one's result.
    settle[0].resolve("stale");
    await flush();
    expect(last(second.states)).toMatchObject({ data: undefined, loading: true });

    settle[1].resolve("fresh");
    await flush();
    expect(last(second.states)).toMatchObject({ data: "fresh", error: undefined, loading: false });

    second.unsubscribe();
  });

  it("does not abort while another instance still waits on the request", async () => {
    const signals: AbortSignal[] = [];
    const settle: Array<{ resolve: (value: string) => void }> = [];
    const fetcher = vi.fn(
      (signal: AbortSignal) =>
        new Promise<string>((resolve) => {
          signals.push(signal);
          settle.push({ resolve });
        }),
    );
    const a = track(createResource("shared-wait", fetcher));
    expect(signals).toHaveLength(1);

    const b = createResource("shared-wait", fetcher);
    const refreshing = b.refresh(); // joins the in-flight request
    expect(signals).toHaveLength(1);

    a.unsubscribe(); // last subscriber leaves, but b still awaits
    expect(signals[0].aborted).toBe(false);

    settle[0].resolve("payload");
    await flush();
    await expect(refreshing).resolves.toBeUndefined();
    expect(signals[0].aborted).toBe(false);
  });

  it("keeps old data and sets error when a refresh fails", async () => {
    vi.useFakeTimers();
    let fail = false;
    const fetcher = vi.fn(async () => {
      if (fail) throw new Error("boom");
      return "good";
    });
    const resource = createResource("failure", fetcher, { staleMs: 60_000 });
    const tracked = track(resource);
    await flush();
    expect(last(tracked.states)).toMatchObject({ data: "good", error: undefined });

    fail = true;
    await resource.refresh(true);
    const state = last(tracked.states);
    expect(state).toMatchObject({ data: "good", loading: false, refreshing: false });
    expect(state.error).toBeInstanceOf(Error);
    expect(state.error?.message).toBe("boom");

    tracked.unsubscribe();
  });

  it("sets error without data when the first load fails", async () => {
    const fetcher = vi.fn(async () => {
      throw new Error("offline");
    });
    const tracked = track(createResource("first-failure", fetcher));
    await flush();
    const state = last(tracked.states);
    expect(state).toMatchObject({ data: undefined, loading: false, refreshing: false });
    expect(state.error?.message).toBe("offline");

    tracked.unsubscribe();
  });
});
