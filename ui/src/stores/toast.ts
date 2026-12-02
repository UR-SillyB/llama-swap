// Global toast notifications (ui-redesign 6: Toaster + stores/toast.ts).
// Module-level Svelte store; at most 3 toasts visible, auto-dismissed after
// 4s (errors 6s, opts.duration wins, 0 = sticky). Timers are plain setTimeout
// so tests can drive them with fake timers.
import { writable, type Writable } from "svelte/store";

export type ToastType = "success" | "error" | "info" | "warning";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
  action?: ToastAction;
  /** Auto-dismiss delay in ms; 0 means sticky. */
  duration: number;
}

export interface ToastOptions {
  action?: ToastAction;
  /** Auto-dismiss delay in ms; 0 = sticky. Defaults: 4000, errors 6000. */
  duration?: number;
}

export const toasts: Writable<ToastItem[]> = writable([]);

const MAX_VISIBLE = 3;
const DEFAULT_DURATION_MS = 4000;
const ERROR_DURATION_MS = 6000;

let nextId = 0;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function clearTimer(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

function clearAllTimers(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

function push(type: ToastType, message: string, opts: ToastOptions = {}): number {
  const id = ++nextId;
  const duration = opts.duration ?? (type === "error" ? ERROR_DURATION_MS : DEFAULT_DURATION_MS);

  toasts.update((list) => {
    const next = [...list, { id, type, message, action: opts.action, duration }];
    // The oldest toast is dropped when a 4th arrives; stop its timer too.
    const overflow = next.length - MAX_VISIBLE;
    if (overflow > 0) {
      for (const dropped of next.slice(0, overflow)) clearTimer(dropped.id);
      return next.slice(overflow);
    }
    return next;
  });

  if (duration > 0) {
    timers.set(id, setTimeout(() => dismiss(id), duration));
  }
  return id;
}

/** Remove one toast by id, or all of them when called without an id. */
export function dismiss(id?: number): void {
  if (id === undefined) {
    clearAllTimers();
    toasts.set([]);
    return;
  }
  clearTimer(id);
  toasts.update((list) => list.filter((t) => t.id !== id));
}

export const toast = {
  success: (message: string, opts?: ToastOptions) => push("success", message, opts),
  error: (message: string, opts?: ToastOptions) => push("error", message, opts),
  info: (message: string, opts?: ToastOptions) => push("info", message, opts),
  warning: (message: string, opts?: ToastOptions) => push("warning", message, opts),
  dismiss,
};
