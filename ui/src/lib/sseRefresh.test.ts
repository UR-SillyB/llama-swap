import { writable } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRevision } from "./sseRefresh";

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

describe("onRevision", () => {
  it("reduces a burst to a leading call and one trailing call", () => {
    vi.useFakeTimers();
    const store = writable(0);
    const fn = vi.fn();
    const stop = onRevision(store, fn, { throttleMs: 1_000 });

    store.set(1); // leading call fires immediately
    expect(fn).toHaveBeenCalledTimes(1);

    store.set(2);
    store.set(3);
    store.set(4);
    expect(fn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1_000); // the trailing call keeps the last event
    expect(fn).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(10_000); // the window stays quiet afterwards
    expect(fn).toHaveBeenCalledTimes(2);

    stop();
  });

  it("ignores the initial value, unchanged values and decreases", () => {
    vi.useFakeTimers();
    const store = writable(5);
    const fn = vi.fn();
    const stop = onRevision(store, fn, { throttleMs: 1_000 });

    // The initial value delivered on subscribe is not an update, and neither
    // is a decrease or a repeat of the same revision.
    store.set(4);
    store.set(4);
    expect(fn).toHaveBeenCalledTimes(0);

    store.set(6); // leading call
    expect(fn).toHaveBeenCalledTimes(1);

    stop();
  });

  it("treats a reset as the new baseline for later increases", () => {
    vi.useFakeTimers();
    const store = writable(57);
    const fn = vi.fn();
    const stop = onRevision(store, fn, { throttleMs: 1_000 });

    store.set(0); // reset: not an update
    expect(fn).toHaveBeenCalledTimes(0);

    store.set(1); // the first increase after it is below the old value
    expect(fn).toHaveBeenCalledTimes(1);

    stop();
  });

  it("defers to exactly one call while hidden, fired on visible", () => {
    vi.useFakeTimers();
    const store = writable(0);
    const fn = vi.fn();
    const stop = onRevision(store, fn, { throttleMs: 1_000 });

    fakeDocument.change("hidden");
    store.set(1);
    store.set(2);
    vi.advanceTimersByTime(10_000);
    expect(fn).toHaveBeenCalledTimes(0); // never called while hidden

    fakeDocument.change("visible");
    expect(fn).toHaveBeenCalledTimes(1); // one catch-up call

    vi.advanceTimersByTime(10_000);
    expect(fn).toHaveBeenCalledTimes(1); // no leftover trailing call

    stop();
  });

  it("turns a pending trailing call into the one deferred call on visible", () => {
    vi.useFakeTimers();
    const store = writable(0);
    const fn = vi.fn();
    const stop = onRevision(store, fn, { throttleMs: 1_000 });

    store.set(1); // leading call
    store.set(2); // trailing call scheduled
    fakeDocument.change("hidden"); // trailing call cancelled, marked pending
    vi.advanceTimersByTime(5_000);
    expect(fn).toHaveBeenCalledTimes(1);

    fakeDocument.change("visible");
    expect(fn).toHaveBeenCalledTimes(2); // the deferred trailing call

    stop();
  });

  it("ignores revisions while enabled is false", () => {
    vi.useFakeTimers();
    const store = writable(0);
    const enabled = writable(false);
    const fn = vi.fn();
    const stop = onRevision(store, fn, { throttleMs: 1_000, enabled });

    store.set(1);
    vi.advanceTimersByTime(5_000);
    expect(fn).toHaveBeenCalledTimes(0);

    enabled.set(true);
    store.set(2); // enabled again: leading call fires
    expect(fn).toHaveBeenCalledTimes(1);

    store.set(3); // inside the window: trailing call scheduled
    enabled.set(false); // disabling cancels it
    vi.advanceTimersByTime(5_000);
    expect(fn).toHaveBeenCalledTimes(1);

    store.set(4); // still disabled: ignored
    vi.advanceTimersByTime(5_000);
    expect(fn).toHaveBeenCalledTimes(1);

    stop();
  });

  it("cleanup cancels a pending trailing call and unsubscribes", () => {
    vi.useFakeTimers();
    const store = writable(0);
    const fn = vi.fn();
    const stop = onRevision(store, fn, { throttleMs: 1_000 });

    store.set(1); // leading call
    store.set(2); // trailing call scheduled
    stop();
    vi.advanceTimersByTime(5_000);
    expect(fn).toHaveBeenCalledTimes(1); // trailing call cancelled

    store.set(3); // unsubscribed: no reaction
    vi.advanceTimersByTime(5_000);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
