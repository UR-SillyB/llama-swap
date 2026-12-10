import { describe, expect, it } from "vitest";
import { excludeInfrastructureGateways, isInfrastructureGateway } from "./modelFilter";

describe("modelFilter", () => {
  it("excludes the dedicated image and document gateways", () => {
    const models = [{ id: "qwen4-35b-a3b" }, { id: "image-gateway" }, { id: "mineru-gateway" }];

    expect(excludeInfrastructureGateways(models)).toEqual([{ id: "qwen4-35b-a3b" }]);
    expect(models).toHaveLength(3);
  });

  it("preserves inference models, aliases, and similarly named entries", () => {
    const ids = [
      "qwen-image-2.1",
      "minimax-h3-image",
      "mineru",
      "image-gateway-v2",
      "rog-web",
      "portal",
      "web",
    ];
    const models = ids.map((id) => ({ id }));

    expect(excludeInfrastructureGateways(models)).toEqual(models);
    expect(isInfrastructureGateway({ id: "qwen-image" })).toBe(false);
  });

  it("ignores records without a string model ID", () => {
    const models = [{}, { id: undefined }, { id: 42 }, { id: "whisper" }];

    expect(excludeInfrastructureGateways(models)).toEqual(models);
  });
});
