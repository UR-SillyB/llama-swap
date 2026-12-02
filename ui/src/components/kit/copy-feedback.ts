// Timing state for CopyButton's "copied" feedback, kept in a plain TS module
// so the 1500 ms revert window is unit-testable with fake timers. The timer
// functions are injectable; defaults use window timers.

export interface CopyFeedbackOptions {
  /** Called whenever the copied flag changes. */
  onChange: (copied: boolean) => void;
  setTimeoutFn?: (fn: () => void, ms: number) => number;
  clearTimeoutFn?: (handle: number) => void;
  /** How long the check mark stays visible. */
  delayMs?: number;
}

export interface CopyFeedback {
  readonly copied: boolean;
  /** Show the check mark and (re)start the revert timer. */
  trigger(): void;
  /** Hide the check mark and cancel the pending timer. */
  reset(): void;
  /** Same as reset; for cleanup on unmount. */
  destroy(): void;
}

export function createCopyFeedback(options: CopyFeedbackOptions): CopyFeedback {
  const {
    onChange,
    // Casts paper over the DOM-vs-node timer handle types; tests inject their own.
    setTimeoutFn = (fn, ms) => setTimeout(fn, ms) as unknown as number,
    clearTimeoutFn = (handle) => clearTimeout(handle),
    delayMs = 1500,
  } = options;

  let copied = false;
  let timer: number | null = null;

  function cancelTimer(): void {
    if (timer !== null) {
      clearTimeoutFn(timer);
      timer = null;
    }
  }

  function setCopied(next: boolean): void {
    if (copied === next) return;
    copied = next;
    onChange(copied);
  }

  return {
    get copied() {
      return copied;
    },
    trigger() {
      cancelTimer();
      setCopied(true);
      // A second trigger within the window restarts the timer (clearTimer above).
      timer = setTimeoutFn(() => {
        timer = null;
        setCopied(false);
      }, delayMs);
    },
    reset() {
      cancelTimer();
      setCopied(false);
    },
    destroy() {
      cancelTimer();
      setCopied(false);
    },
  };
}
