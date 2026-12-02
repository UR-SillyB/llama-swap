import { readable } from "svelte/store";
import type { Readable } from "svelte/store";
import { pageVisible } from "./visibility";

/**
 * A shared one-second clock: every consumer of `$now1s` reads the same
 * `Date.now()` tick from a single `setInterval`, so components stop handing
 * out their own timers (uptime displays, relative timestamps).
 *
 * The interval runs only while there is at least one subscriber and the page
 * is visible; it is torn down when the page hides or the last subscriber
 * leaves, and a fresh `Date.now()` is emitted the moment the page becomes
 * visible again.
 */
export const now1s: Readable<number> = readable(0, (set) => {
  let interval: ReturnType<typeof setInterval> | null = null;
  let firstCallback = true;

  // A new subscriber always gets the current time right away, even if the
  // page is hidden (nothing re-renders then, but the value stays usable).
  set(Date.now());

  const stopVisible = pageVisible.subscribe((visible) => {
    if (visible) {
      // The first callback runs right after the set above; a later
      // visible transition emits a catch-up value before resuming.
      if (!firstCallback) set(Date.now());
      firstCallback = false;
      if (interval === null) interval = setInterval(() => set(Date.now()), 1000);
    } else {
      firstCallback = false;
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
    }
  });

  return () => {
    stopVisible();
    if (interval !== null) clearInterval(interval);
  };
});
