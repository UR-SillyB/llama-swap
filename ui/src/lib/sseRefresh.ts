import type { Readable } from "svelte/store";
import { pageVisible } from "../stores/visibility";

/**
 * Run `fn` (throttled) whenever a revision store such as `activityRevision`
 * increases — the shared replacement for the per-page "SSE bumped the
 * revision, refresh, but at most every N seconds" effects.
 *
 * - At most one call per `throttleMs`: a leading call when the window has
 *   elapsed, otherwise one trailing call at the end of the window, so the
 *   last event of a burst is never lost.
 * - While the page is hidden `fn` is never called; updates accumulate into a
 *   single pending flag and becoming visible calls `fn` exactly once.
 * - While `enabled` is false revisions are ignored entirely and nothing is
 *   scheduled; disabling also cancels a pending trailing call. Pages are
 *   expected to refetch through their own mount/filter effects when `enabled`
 *   turns true again.
 *
 * Returns a cleanup that unsubscribes and cancels any pending trailing call.
 */
export function onRevision(
  store: Readable<number>,
  fn: () => void,
  opts: { throttleMs: number; enabled?: Readable<boolean> },
): () => void {
  const throttleMs = opts.throttleMs;
  let destroyed = false;
  let visible = true;
  let enabled = true;
  let seen: number | null = null; // last revision the store delivered
  let lastRun = -Infinity; // when fn last ran
  let trailing: ReturnType<typeof setTimeout> | null = null;
  let pendingWhileHidden = false;

  function fire(now: number): void {
    lastRun = now;
    fn();
  }

  function cancelTrailing(): void {
    if (trailing !== null) {
      clearTimeout(trailing);
      trailing = null;
    }
  }

  function schedule(): void {
    const now = Date.now();
    if (now - lastRun >= throttleMs) {
      fire(now); // leading call
    } else if (trailing === null) {
      // One trailing call at the end of the window keeps the last event.
      trailing = setTimeout(() => {
        trailing = null;
        if (destroyed) return;
        if (!visible) {
          pendingWhileHidden = true;
          return;
        }
        fire(Date.now());
      }, throttleMs - (now - lastRun));
    }
  }

  const stopVisible = pageVisible.subscribe((nowVisible) => {
    visible = nowVisible;
    if (destroyed) return;
    if (!nowVisible) {
      // A trailing call that can no longer run becomes the pending update.
      if (trailing !== null) {
        cancelTrailing();
        pendingWhileHidden = true;
      }
    } else if (pendingWhileHidden) {
      pendingWhileHidden = false;
      fire(Date.now());
    }
  });

  const stopEnabled =
    opts.enabled?.subscribe((value) => {
      enabled = value;
      if (!value) cancelTrailing();
    }) ?? (() => {});

  const stopStore = store.subscribe((revision) => {
    if (seen === null) {
      seen = revision; // initial delivery, not an increase
      return;
    }
    if (!enabled) return;
    if (revision <= seen) {
      // A reset (e.g. back to 0) is not an update, but it is the new
      // baseline: the next increase must count even below the old value.
      seen = revision;
      return;
    }
    seen = revision;
    if (!visible) {
      pendingWhileHidden = true;
      return;
    }
    schedule();
  });

  return () => {
    destroyed = true;
    cancelTrailing();
    stopStore();
    stopVisible();
    stopEnabled();
  };
}
