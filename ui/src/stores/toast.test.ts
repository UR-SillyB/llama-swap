import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { dismiss, toast, toasts } from "./toast";

beforeEach(() => {
  vi.useFakeTimers();
  dismiss();
});

afterEach(() => {
  vi.useRealTimers();
  dismiss();
});

describe("toast store", () => {
  it("pushes toasts with type and message", () => {
    toast.success("已保存");
    toast.error("保存失败");

    const list = get(toasts);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ type: "success", message: "已保存" });
    expect(list[1]).toMatchObject({ type: "error", message: "保存失败" });
  });

  it("keeps at most 3 visible, dropping the oldest", () => {
    toast.info("第一条");
    toast.info("第二条");
    toast.info("第三条");
    toast.info("第四条");

    const list = get(toasts);
    expect(list).toHaveLength(3);
    expect(list.map((t) => t.message)).toEqual(["第二条", "第三条", "第四条"]);
  });

  it("auto-dismisses after 4 seconds", () => {
    toast.info("稍等");
    vi.advanceTimersByTime(3999);
    expect(get(toasts)).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(get(toasts)).toHaveLength(0);
  });

  it("auto-dismisses errors after 6 seconds", () => {
    toast.error("出错了");
    vi.advanceTimersByTime(5999);
    expect(get(toasts)).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(get(toasts)).toHaveLength(0);
  });

  it("honours opts.duration over the defaults", () => {
    toast.info("自定义", { duration: 1000 });
    vi.advanceTimersByTime(4000);
    expect(get(toasts)).toHaveLength(0);
  });

  it("keeps sticky toasts (duration 0) forever", () => {
    toast.warning("常驻", { duration: 0 });
    vi.advanceTimersByTime(60_000);
    expect(get(toasts)).toHaveLength(1);
  });

  it("dismiss(id) removes only that toast and cancels its timer", () => {
    const first = toast.info("第一条");
    toast.info("第二条");

    dismiss(first);
    const list = get(toasts);
    expect(list).toHaveLength(1);
    expect(list[0].message).toBe("第二条");

    // The dropped toast's timer must not linger and must not remove others.
    vi.advanceTimersByTime(10_000);
    expect(get(toasts)).toHaveLength(0);
  });

  it("dismiss() without an id clears everything", () => {
    toast.info("a");
    toast.error("b");
    dismiss();
    expect(get(toasts)).toHaveLength(0);
  });

  it("carries an action button config", () => {
    const onClick = vi.fn();
    toast.success("已发送", { action: { label: "撤销", onClick } });
    expect(get(toasts)[0].action).toEqual({ label: "撤销", onClick });
  });
});
