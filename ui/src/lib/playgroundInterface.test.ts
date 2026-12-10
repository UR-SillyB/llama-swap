import { describe, expect, it } from "vitest";
import { buildModelOptions } from "./modelUtils";
import type { Model } from "./types";
import type { PlaygroundModelRequest } from "../stores/playground";
import {
  PLAYGROUND_TAB_MATCHERS,
  playgroundTabForMatcher,
  requestedModelForSelector,
} from "./playgroundInterface";

function model(id: string, extra: Partial<Model> = {}): Model {
  return {
    id,
    state: "ready",
    name: id,
    description: "",
    unlisted: false,
    peerID: "",
    playgroundType: "model",
    ...extra,
  };
}

const models: Model[] = [
  model("fake-fast", { aliases: ["fast-alias"] }),
  model("hidden", { unlisted: true }),
  model("profile-a", { playgroundType: "profile" }),
  model("selector-a", { playgroundType: "selector" }),
  model("node-a/remote", { playgroundType: "peer", peerID: "node-a" }),
];

function optionsFor(tab: keyof typeof PLAYGROUND_TAB_MATCHERS) {
  return buildModelOptions({
    models: models.filter((item) => item.playgroundType === "model" || item.playgroundType === "peer"),
    profiles: models.filter((item) => item.playgroundType === "profile"),
    selectors: models.filter((item) => item.playgroundType === "selector"),
    matcher: PLAYGROUND_TAB_MATCHERS[tab],
  });
}

function request(tab: PlaygroundModelRequest["tab"], id: string): PlaygroundModelRequest {
  return { tab, model: id, revision: 1 };
}

describe("playgroundInterface deep links", () => {
  it("recognizes each single-model tab by its existing selector matcher", () => {
    for (const [tab, matcher] of Object.entries(PLAYGROUND_TAB_MATCHERS)) {
      expect(playgroundTabForMatcher(matcher)).toBe(tab);
      expect(playgroundTabForMatcher({ ...matcher })).toBe(tab);
    }
    expect(playgroundTabForMatcher(undefined)).toBeNull();
    expect(playgroundTabForMatcher({ capabilities: ["function_calling"] })).toBe("docs");
  });

  it("does not confuse matchAny with the default all-capabilities matcher", () => {
    expect(
      playgroundTabForMatcher({ capabilities: ["reranker"], matchAny: true }),
    ).toBeNull();
  });

  it("selects an eligible model even when it reports no capabilities", () => {
    expect(
      requestedModelForSelector(request("chat", "fake-fast"), PLAYGROUND_TAB_MATCHERS.chat, optionsFor("chat")),
    ).toBe("fake-fast");
  });

  it("accepts aliases, profiles, selectors and peer models listed by the selector", () => {
    for (const id of ["fast-alias", "profile-a", "selector-a", "node-a/remote"]) {
      expect(
        requestedModelForSelector(request("chat", id), PLAYGROUND_TAB_MATCHERS.chat, optionsFor("chat")),
      ).toBe(id);
    }
  });

  it("leaves the persisted selection alone for unknown or unlisted models", () => {
    for (const id of ["missing", "hidden"]) {
      expect(
        requestedModelForSelector(request("chat", id), PLAYGROUND_TAB_MATCHERS.chat, optionsFor("chat")),
      ).toBeNull();
    }
  });

  it("only applies a request to the selector owned by the requested mode", () => {
    expect(
      requestedModelForSelector(request("docs", "fake-fast"), PLAYGROUND_TAB_MATCHERS.chat, optionsFor("chat")),
    ).toBeNull();
    expect(
      requestedModelForSelector(request("docs", "fake-fast"), PLAYGROUND_TAB_MATCHERS.docs, optionsFor("docs")),
    ).toBe("fake-fast");
  });

  it("keeps the docs agent on function-calling models", () => {
    expect(playgroundTabForMatcher({ capabilities: ["function_calling"] })).toBe("docs");
    expect(
      requestedModelForSelector(request("chat", "fake-fast"), PLAYGROUND_TAB_MATCHERS.docs, optionsFor("docs")),
    ).toBeNull();
  });
});
