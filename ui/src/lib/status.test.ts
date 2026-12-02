import { describe, expect, it } from "vitest";
import { httpStatusTone, modelStatus } from "./status";
import type { Model } from "./types";

function fixture(overrides: Partial<Model> = {}): Model {
  return {
    id: "test-model",
    state: "stopped",
    name: "Test Model",
    description: "",
    unlisted: false,
    peerID: "",
    ...overrides,
  };
}

describe("httpStatusTone", () => {
  it("maps 2xx to success", () => {
    expect(httpStatusTone(200)).toBe("success");
    expect(httpStatusTone(204)).toBe("success");
    expect(httpStatusTone(299)).toBe("success");
  });

  it("maps 3xx to info", () => {
    expect(httpStatusTone(301)).toBe("info");
    expect(httpStatusTone(307)).toBe("info");
  });

  it("maps 4xx to warning", () => {
    expect(httpStatusTone(400)).toBe("warning");
    expect(httpStatusTone(404)).toBe("warning");
    expect(httpStatusTone(429)).toBe("warning");
  });

  it("maps 5xx to destructive", () => {
    expect(httpStatusTone(500)).toBe("destructive");
    expect(httpStatusTone(503)).toBe("destructive");
  });

  it("keeps non-responses neutral", () => {
    expect(httpStatusTone(199)).toBe("neutral");
    expect(httpStatusTone(0)).toBe("neutral");
  });
});

describe("modelStatus", () => {
  it("maps ready to success 就绪", () => {
    expect(modelStatus(fixture({ state: "ready" }))).toEqual({ tone: "success", label: "就绪" });
  });

  it("maps starting to warning 加载中", () => {
    expect(modelStatus(fixture({ state: "starting" }))).toEqual({ tone: "warning", label: "加载中" });
  });

  it("appends the loading percentage when the upstream reports progress", () => {
    expect(modelStatus(fixture({ state: "starting", loadingProgress: 0.424 }))).toEqual({
      tone: "warning",
      label: "加载中 42%",
    });
  });

  it("maps stopping to warning 停止中", () => {
    expect(modelStatus(fixture({ state: "stopping" }))).toEqual({ tone: "warning", label: "停止中" });
  });

  it("maps stopped to neutral 未加载", () => {
    expect(modelStatus(fixture({ state: "stopped" }))).toEqual({ tone: "neutral", label: "未加载" });
    expect(modelStatus(fixture({ state: "shutdown" }))).toEqual({ tone: "neutral", label: "未加载" });
    expect(modelStatus(fixture({ state: "unknown" }))).toEqual({ tone: "neutral", label: "未加载" });
  });

  it("reports a future breaker_until as destructive 故障", () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(modelStatus(fixture({ state: "ready", breaker_until: future }))).toEqual({
      tone: "destructive",
      label: "故障",
    });
  });

  it("ignores an already-expired breaker_until", () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    expect(modelStatus(fixture({ state: "ready", breaker_until: past }))).toEqual({
      tone: "success",
      label: "就绪",
    });
  });

  it("reports a set start_error as destructive 故障", () => {
    expect(modelStatus(fixture({ state: "stopped", start_error: "port in use" }))).toEqual({
      tone: "destructive",
      label: "故障",
    });
  });

  it("reports a crashed state as destructive 故障", () => {
    expect(modelStatus(fixture({ state: "error" as Model["state"] }))).toEqual({
      tone: "destructive",
      label: "故障",
    });
  });

  it("reports peer models as info 远端 before checking anything else", () => {
    expect(modelStatus(fixture({ state: "ready", peerID: "peer-1", start_error: "boom" }))).toEqual({
      tone: "info",
      label: "远端",
    });
  });
});
