import { describe, expect, it, vi } from "vitest";
import { buildPackFormData } from "./studioSubmit";
import { classifyPackToWorkshop, packDefaultForm, packForMode, type WorkflowPack } from "./studioTypes";

const pack: WorkflowPack = {
  id: "k2-inpaint",
  mode: "pack-k2-inpaint",
  label: "K2 局部重绘",
  description: "图像局部修复",
  revision: "revision",
  variants: [{ id: "default", label: "按词分割" }, { id: "brush", label: "画笔蒙版" }],
  params: [
    { name: "image", type: "image", label: "原图", required: true },
    { name: "mask", type: "image", label: "画笔蒙版", required: true, showOn: ["brush"] },
    { name: "mask_query", type: "text", label: "分割目标", required: true, showOn: ["default"] },
    { name: "steps", type: "int", label: "步数", default: 8 },
  ],
};

describe("Studio workflow packs", () => {
  it("uses the installed graph for a covered mode while retaining the legacy tool", () => {
    expect(packForMode([pack], "inpaint")).toBe(pack);
    expect(packForMode([pack], "legacy:inpaint")).toBeUndefined();
    const upscale = { ...pack, id: "upscale", mode: "upscale" };
    expect(packForMode([pack, upscale], "upscale")).toBe(upscale);
    expect(classifyPackToWorkshop(pack)).toBe("edit");
  });

  it("submits the canvas image reference and drawn mask for the selected variant", () => {
    const fail = vi.fn();
    const mask = new File(["mask"], "mask.png", { type: "image/png" });
    const fd = buildPackFormData(pack, "brush", { ...packDefaultForm(pack, "brush"), mask_query: "衣服" }, {
      image: { rel: "output/原图.png" },
      mask: { file: mask },
    }, fail);

    expect(fail).not.toHaveBeenCalled();
    expect(Object.fromEntries(fd!.entries())).toEqual({
      variant: "brush",
      revision: "revision",
      image_rel: "output/原图.png",
      mask,
      steps: "8",
    });
  });

  it("requires the segmentation target only when using text-guided masking", () => {
    const fail = vi.fn();
    expect(buildPackFormData(pack, "default", {}, { image: { rel: "input.png" } }, fail)).toBeNull();
    expect(fail).toHaveBeenCalledWith("请填写分割目标");
  });
});
