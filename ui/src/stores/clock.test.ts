import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { now1s } from "./clock";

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

describe("now1s", () => {
  it("emits the current time on subscribe and ticks once per second", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    const seen: number[] = [];
    const unsubscribe = now1s.subscribe((now) => seen.push(now));
    const start = seen[0];

    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(1000);
    // Fake Date moves with the timers, so every tick has a new value.
    expect(seen).toEqual([start, start + 1000, start + 2000]);

    unsubscribe();
    vi.advanceTimersByTime(10000);
    expect(seen).toHaveLength(3);
  });

  it("emits immediately again when a new subscriber arrives", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    const first: number[] = [];
    const unsubFirst = now1s.subscribe((now) => first.push(now));
    vi.advanceTimersByTime(5500);
    unsubFirst();

    const second: number[] = [];
    const unsubSecond = now1s.subscribe((now) => second.push(now));
    expect(second).toHaveLength(1);
    expect(second[0]).toBe(Date.now());

    unsubSecond();
  });

  it("stops ticking while the page is hidden and catches up on visible", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    const seen: number[] = [];
    const unsubscribe = now1s.subscribe((now) => seen.push(now));
    const start = seen[0];
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([start, start + 1000]);

    fakeDocument.change("hidden");
    vi.advanceTimersByTime(30000);
    expect(seen).toEqual([start, start + 1000]);

    fakeDocument.change("visible");
    // One catch-up emit right away, then normal ticking resumes.
    expect(seen).toEqual([start, start + 1000, Date.now()]);
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([start, start + 1000, start + 31000, start + 32000]);

    unsubscribe();
  });
});
