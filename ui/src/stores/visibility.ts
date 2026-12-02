import { writable } from "svelte/store";
import type { Readable } from "svelte/store";

/**
 * True while the page can be seen by the user, mirroring
 * `document.visibilityState === "visible"`. Long-running work (polling,
 * SSE-driven refreshes, the shared clock) pauses while this is false and
 * catches up once when the page becomes visible again.
 *
 * There is no `document` in Node (tests/SSR), which counts as visible so
 * consumers keep working there. The `visibilitychange` listener is installed
 * once, lazily on the first subscribe, and lives for the whole page — exactly
 * one listener, never re-registered, nothing to leak.
 */
const store = writable(currentVisibility());

let listenerInstalled = false;

export const pageVisible: Readable<boolean> = {
  subscribe(run) {
    if (!listenerInstalled && typeof document !== "undefined") {
      listenerInstalled = true;
      document.addEventListener("visibilitychange", () => store.set(currentVisibility()));
    }
    return store.subscribe(run);
  },
};

function currentVisibility(): boolean {
  if (typeof document === "undefined") return true;
  return document.visibilityState === "visible";
}
