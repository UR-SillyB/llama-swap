import { visiblePackParams, type BuiltinMode, type BuiltinModeId, type WorkflowPack } from "./studioTypes";

export interface SubmitSource {
  file?: File | null;
  rel?: string | null;
}

export interface SubmitContext {
  source: SubmitSource | null;
  refImage: SubmitSource | null;
  sourceVideo: File | null;
  convertFiles: File[];
  getMaskBlob: () => Promise<Blob | null>;
}

export function appendIfSet(fd: FormData, form: Record<string, string>, keys: string[]) {
  for (const k of keys) {
    const v = form[k];
    if (v !== undefined && String(v).trim() !== "") fd.append(k, v);
  }
}

function appendSource(fd: FormData, src: SubmitSource | null, ref = false): boolean {
  if (!src || (!src.file && !src.rel)) return false;
  if (src.file) fd.append(ref ? "ref_image" : "image", src.file);
  else if (src.rel) fd.append(ref ? "ref_rel" : "image_rel", src.rel);
  return true;
}

const PROMPT_REQUIRED: BuiltinModeId[] = ["t2i", "arena", "layout", "edit"];

/** 提交前的本地校验；返回错误提示文案，合法时返回 null。 */
export function validateSubmission(
  mode: BuiltinMode,
  form: Record<string, string>,
  ctx: SubmitContext,
): string | null {
  if (PROMPT_REQUIRED.includes(mode.id) && !(form.prompt ?? "").trim()) return "请先填写提示词";
  if (mode.id === "inpaint" && (form.engine ?? "qwen") !== "zimage" && !(form.prompt ?? "").trim()) {
    return "qwen 引擎的局部重绘需要填写重绘要求";
  }
  if (mode.id === "arena" && (form.models ?? "[]") === "[]") return "请至少选择一个对战模型";
  if (mode.needsImage && !ctx.source) return "请先上传图片";
  if (mode.needsVideo && !ctx.sourceVideo) return "请先上传视频文件";
  if (mode.id === "convert" && ctx.convertFiles.length === 0) return "请先添加要转换的图片";
  if (mode.id === "outpaint") {
    const pads = ["pad_top", "pad_bottom", "pad_left", "pad_right"].some((k) => Number(form[k]) > 0);
    if (!pads) return "请至少设置一个方向的扩展幅度";
  }
  return null;
}

/** 画笔模式需要蒙版：无笔迹时返回 null 由调用方提示。 */
export async function maskRequired(mode: BuiltinMode, ctx: SubmitContext): Promise<boolean> {
  if (!mode.needsMask) return true;
  const blob = await ctx.getMaskBlob();
  return blob !== null;
}

/** 按后端字段名 1:1 组装内置模式的 FormData；校验失败时通过 fail 提示并返回 null。 */
export async function buildBuiltinFormData(
  mode: BuiltinMode,
  form: Record<string, string>,
  ctx: SubmitContext,
  fail: (msg: string) => boolean,
): Promise<FormData | null> {
  const fd = new FormData();
  const need = (ok: boolean, msg: string) => {
    if (!ok) fail(msg);
    return ok;
  };
  switch (mode.id) {
    case "t2i":
      appendIfSet(fd, form, [
        "engine", "model", "prompt", "negative_prompt", "aspect_ratio", "megapixels",
        "batch_size", "seed", "steps", "cfg",
      ]);
      break;
    case "arena":
      appendIfSet(fd, form, [
        "engine", "models", "prompt", "negative_prompt", "aspect_ratio", "megapixels",
        "steps", "cfg", "unified", "seed",
      ]);
      break;
    case "layout":
      appendIfSet(fd, form, ["prompt", "planner", "layout_mode", "output_language", "width", "height", "steps", "cfg", "seed"]);
      break;
    case "edit":
      appendIfSet(fd, form, [
        "prompt", "model", "negative_prompt", "seed", "quality", "auto_optimize",
        "lora_consistency", "lora_consistency_strength", "size",
      ]);
      if (!need(appendSource(fd, ctx.source), "请先上传要修改的图片")) return null;
      break;
    case "inpaint":
    case "remove": {
      appendIfSet(fd, form, [
        "prompt", "quality", "lora_strength", "mask_fill", "seed", "engine", "auto_optimize",
      ]);
      if (!need(appendSource(fd, ctx.source), "请先上传原图")) return null;
      const blob = await ctx.getMaskBlob();
      if (!need(blob !== null, "请先用画笔涂抹要处理的区域")) return null;
      fd.append("mask", new File([blob as Blob], "mask.png", { type: "image/png" }));
      if (mode.id === "inpaint") appendSource(fd, ctx.refImage, true);
      break;
    }
    case "outpaint":
      appendIfSet(fd, form, [
        "prompt", "pad_top", "pad_bottom", "pad_left", "pad_right", "unit",
        "max_side", "quality", "lora_strength", "seed",
      ]);
      if (!need(appendSource(fd, ctx.source), "请先上传需要扩展的原图")) return null;
      break;
    case "upscale":
      appendIfSet(fd, form, ["algorithm", "scale", "prompt", "seed"]);
      if (!need(appendSource(fd, ctx.source), "请先上传需要放大的图片")) return null;
      break;
    case "hd-restore":
      appendIfSet(fd, form, ["target_long", "color", "blur", "steps", "seed"]);
      if (!need(appendSource(fd, ctx.source), "请先上传需要修复的图片")) return null;
      break;
    case "anime-real":
      appendIfSet(fd, form, ["prompt", "negative_prompt", "megapixels", "steps", "cfg", "seed"]);
      if (!need(appendSource(fd, ctx.source), "请先上传动漫或插画图片")) return null;
      break;
    case "video-upscale":
      appendIfSet(fd, form, ["scale", "fps", "format", "codec", "seed"]);
      if (!need(ctx.sourceVideo !== null, "请先上传视频文件")) return null;
      fd.append("video", ctx.sourceVideo as File);
      break;
    case "convert": {
      if (!need(ctx.convertFiles.length > 0, "请先添加要转换的图片")) return null;
      for (const f of ctx.convertFiles) fd.append("files", f);
      appendIfSet(fd, form, ["format", "mode", "quality", "subfolder", "naming"]);
      break;
    }
  }
  return fd;
}

/** 动态工作流包提交：仅提交当前变体可见的标量参数与已选文件。 */
export function buildPackFormData(
  pack: WorkflowPack,
  variant: string,
  form: Record<string, string>,
  files: Record<string, SubmitSource | null>,
  fail: (msg: string) => boolean,
): FormData | null {
  const fd = new FormData();
  fd.append("variant", variant);
  if (pack.revision) fd.append("revision", pack.revision);
  for (const p of visiblePackParams(pack, variant)) {
    const v = form[p.name];
    if (p.type === "image" || p.type === "video") {
      const input = files[p.name];
      if (input?.file) fd.append(p.name, input.file);
      else if (p.type === "image" && input?.rel) fd.append(`${p.name}_rel`, input.rel);
      else if (p.required) {
        fail(`请选择${p.label}`);
        return null;
      }
    } else if (v?.trim()) {
      fd.append(p.name, v);
    } else if (p.required && p.default === undefined) {
      fail(`请填写${p.label}`);
      return null;
    }
  }
  return fd;
}
