import { get } from "svelte/store";
import { describe, expect, it } from "vitest";
import {
  isPlaygroundTab,
  migratedPlaygroundTool,
  playgroundModelRequest,
  playgroundTabs,
  requestPlaygroundModel,
  resetUnknownPlaygroundTab,
  selectedPlaygroundTab,
  type PlaygroundTab,
} from "./playground";

const removedTab = "images" as unknown as PlaygroundTab;

describe("selectedPlaygroundTab", () => {
  it("falls back to the first mode when the stored one was removed", () => {
    selectedPlaygroundTab.set(removedTab);
    resetUnknownPlaygroundTab();
    expect(get(selectedPlaygroundTab)).toBe(playgroundTabs[0].id);
  });

  it("leaves a current mode alone", () => {
    selectedPlaygroundTab.set("realtime");
    resetUnknownPlaygroundTab();
    expect(get(selectedPlaygroundTab)).toBe("realtime");
  });

  it("offers the five everyday modes and no developer tools", () => {
    expect(playgroundTabs.map((tab) => tab.id)).toEqual(["chat", "speech", "audio", "realtime", "docs"]);
    expect(playgroundTabs.map((tab) => tab.label)).toEqual([
      "AI 对话",
      "语音合成",
      "语音转写",
      "实时语音",
      "文档问答助手",
    ]);
  });

  it("validates query mode names and identifies migrated developer tools", () => {
    expect(isPlaygroundTab("chat")).toBe(true);
    expect(isPlaygroundTab("docs")).toBe(true);
    expect(isPlaygroundTab("images")).toBe(false);
    expect(isPlaygroundTab("unknown")).toBe(false);
    expect(isPlaygroundTab(null)).toBe(false);

    expect(migratedPlaygroundTool("images")).toBe("image");
    expect(migratedPlaygroundTool("rerank")).toBe("rerank");
    expect(migratedPlaygroundTool("concurrency")).toBe("concurrency");
    expect(migratedPlaygroundTool("chat")).toBeNull();
    expect(migratedPlaygroundTool(null)).toBeNull();
  });
});

describe("playgroundModelRequest", () => {
  it("targets the requested mode and gives every change a new revision", () => {
    requestPlaygroundModel("chat", "fake-fast");
    const first = get(playgroundModelRequest);
    requestPlaygroundModel("chat", "fake-slow");
    const second = get(playgroundModelRequest);

    expect(first).toMatchObject({ tab: "chat", model: "fake-fast" });
    expect(second).toMatchObject({ tab: "chat", model: "fake-slow" });
    expect(second!.revision).toBeGreaterThan(first!.revision);
  });

  it("can target another mode without changing the persisted mode", () => {
    selectedPlaygroundTab.set("chat");
    requestPlaygroundModel("realtime", "fake-fast");
    expect(get(playgroundModelRequest)).toMatchObject({ tab: "realtime", model: "fake-fast" });
    expect(get(selectedPlaygroundTab)).toBe("chat");
  });

  it("ignores an empty model parameter", () => {
    const before = get(playgroundModelRequest);
    requestPlaygroundModel("chat", "");
    expect(get(playgroundModelRequest)).toBe(before);
  });
});