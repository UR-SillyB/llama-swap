import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageVisible } from "./visibility";

/**
 * Minimal stand-in for the DOM `document` global: enough of the
 * visibilitychange contract for the stores in this file. One instance is
 * shared for the whole test file because pageVisible installs its listener
 * once, on first subscribe, and keeps it for the module's lifetime.
 */
class FakeDocument {
  visibilityState: "visible" | "hidden" = "visible";
  private listeners = new Set<() => void>();

  addEventListener(type: string, listener: () => void): void {
    if (type === "visibilitychange") this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    if (type === "visibilitychange") this.listeners.delete(listener);
  }

  /** Simulates the browser firing visibilitychange for the given state. */
  change(state: "visible" | "hidden"): void {
    this.visibilityState = state;
    for (const listener of [...this.listeners]) listener();
  }

  listenerCount(): number {
    return this.listeners.size;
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

describe("pageVisible", () => {
  it("is true without a document global", () => {
    // Unstub so `typeof document === "undefined"` again, like in Node.
    vi.unstubAllGlobals();
    expect(get(pageVisible)).toBe(true);
  });

  it("mirrors document.visibilityState and updates on visibilitychange", () => {
    const seen: boolean[] = [];
    const unsubscribe = pageVisible.subscribe((visible) => seen.push(visible));

    expect(get(pageVisible)).toBe(true);

    fakeDocument.change("hidden");
    expect(get(pageVisible)).toBe(false);
    fakeDocument.change("visible");
    expect(get(pageVisible)).toBe(true);

    unsubscribe();
    expect(seen).toEqual([true, false, true]);
  });

  it("installs exactly one document listener despite resubscribing", () => {
    const unsubs = [pageVisible.subscribe(() => {}), pageVisible.subscribe(() => {})];
    expect(fakeDocument.listenerCount()).toBe(1);

    unsubs.forEach((unsub) => unsub());
    pageVisible.subscribe(() => {})();
    pageVisible.subscribe(() => {})();

    expect(fakeDocument.listenerCount()).toBe(1);
    // The single surviving listener still drives updates.
    fakeDocument.change("hidden");
    expect(get(pageVisible)).toBe(false);
  });
});
