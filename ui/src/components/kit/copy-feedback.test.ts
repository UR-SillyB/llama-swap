import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCopyFeedback } from "./copy-feedback";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createCopyFeedback", () => {
  it("sets copied on trigger and clears it after 1500 ms", () => {
    const changes: boolean[] = [];
    const feedback = createCopyFeedback({ onChange: (v) => changes.push(v) });

    expect(feedback.copied).toBe(false);
    feedback.trigger();
    expect(feedback.copied).toBe(true);

    vi.advanceTimersByTime(1499);
    expect(feedback.copied).toBe(true);
    vi.advanceTimersByTime(1);
    expect(feedback.copied).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it("restarts the timer on a second trigger within the window", () => {
    const feedback = createCopyFeedback({ onChange: () => {} });

    feedback.trigger();
    vi.advanceTimersByTime(1000);
    feedback.trigger();
    // 500 ms after the first trigger the window should still be open because
    // the second trigger reset it.
    vi.advanceTimersByTime(1000);
    expect(feedback.copied).toBe(true);
    vi.advanceTimersByTime(500);
    expect(feedback.copied).toBe(false);
  });

  it("reset() hides the check immediately and cancels the timer", () => {
    const feedback = createCopyFeedback({ onChange: () => {} });
    feedback.trigger();
    feedback.reset();

    expect(feedback.copied).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(feedback.copied).toBe(false);
  });

  it("destroy() cancels the pending revert", () => {
    const changes: boolean[] = [];
    const feedback = createCopyFeedback({ onChange: (v) => changes.push(v) });

    feedback.trigger();
    feedback.destroy();
    expect(feedback.copied).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(feedback.copied).toBe(false);
    expect(changes).toEqual([true, false]);
  });

  it("uses the injected timer functions", () => {
    const setTimeoutFn = vi.fn((_fn: () => void, ms: number) => ms * 2);
    const clearTimeoutFn = vi.fn();
    const feedback = createCopyFeedback({
      onChange: () => {},
      setTimeoutFn,
      clearTimeoutFn,
      delayMs: 900,
    });

    feedback.trigger();
    expect(setTimeoutFn).toHaveBeenCalledWith(expect.any(Function), 900);

    feedback.reset();
    expect(clearTimeoutFn).toHaveBeenCalledWith(1800);
  });
});
