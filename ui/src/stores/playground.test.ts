import { get } from "svelte/store";
import { describe, expect, it } from "vitest";
import {
  isPlaygroundTab,
  playgroundModelRequest,
  playgroundTabs,
  requestPlaygroundModel,
  resetUnknownPlaygroundTab,
  selectedPlaygroundTab,
  type PlaygroundTab,
} from "./playground";

// "docs" was the Help tab. It is a page of its own now, so a browser that
// still has it stored would open the Playground on a tab that no longer
// exists: every panel hidden, and a header reading "Playground /".
const removedTab = "docs" as unknown as PlaygroundTab;

describe("selectedPlaygroundTab", () => {
  it("falls back to the first tab when the stored one was removed", () => {
    selectedPlaygroundTab.set(removedTab);
    resetUnknownPlaygroundTab();
    expect(get(selectedPlaygroundTab)).toBe(playgroundTabs[0].id);
  });

  it("leaves a tab that still exists alone", () => {
    selectedPlaygroundTab.set("rerank");
    resetUnknownPlaygroundTab();
    expect(get(selectedPlaygroundTab)).toBe("rerank");
  });

  it("no longer offers Help as a tab", () => {
    expect(playgroundTabs.map((tab) => tab.id)).not.toContain("docs");
    expect(playgroundTabs.map((tab) => tab.label)).not.toContain("Help");
  });

  it("validates query tab names", () => {
    expect(isPlaygroundTab("chat")).toBe(true);
    expect(isPlaygroundTab("concurrency")).toBe(true);
    expect(isPlaygroundTab("docs")).toBe(false);
    expect(isPlaygroundTab("unknown")).toBe(false);
    expect(isPlaygroundTab(null)).toBe(false);
  });
});

describe("playgroundModelRequest", () => {
  it("targets the requested tab and gives every change a new revision", () => {
    requestPlaygroundModel("chat", "fake-fast");
    const first = get(playgroundModelRequest);
    requestPlaygroundModel("chat", "fake-slow");
    const second = get(playgroundModelRequest);

    expect(first).toMatchObject({ tab: "chat", model: "fake-fast" });
    expect(second).toMatchObject({ tab: "chat", model: "fake-slow" });
    expect(second!.revision).toBeGreaterThan(first!.revision);
  });

  it("can target another tab without changing the persisted tab", () => {
    selectedPlaygroundTab.set("chat");
    requestPlaygroundModel("rerank", "fake-fast");
    expect(get(playgroundModelRequest)).toMatchObject({ tab: "rerank", model: "fake-fast" });
    expect(get(selectedPlaygroundTab)).toBe("chat");
  });

  it("ignores an empty model parameter", () => {
    const before = get(playgroundModelRequest);
    requestPlaygroundModel("chat", "");
    expect(get(playgroundModelRequest)).toBe(before);
  });
});
