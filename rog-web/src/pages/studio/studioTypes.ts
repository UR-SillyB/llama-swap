import { IMAGE_GW } from "@/lib/api";

// ---------- 工坊与视图 ----------

export type WorkshopId = "create" | "edit" | "style" | "convert";
export type StudioView = WorkshopId | "gallery";

export interface WorkshopMeta {
  id: WorkshopId;
  label: string;
  desc: string;
}

export const WORKSHOPS: WorkshopMeta[] = [
  { id: "create", label: "文生图工坊", desc: "从零生成画面 · 模型对战 · 图文排版" },
  { id: "edit", label: "修图与编辑", desc: "指令修图 · 局部重绘 · 智能消除 · 扩图" },
  { id: "style", label: "风格与修复", desc: "超清放大 · 老照片修复 · 漫转真 · 视频超分" },
  { id: "convert", label: "格式转换", desc: "批量格式转换与压缩导出" },
];

// ---------- 内置模式 ----------

export type BuiltinModeId =
  | "t2i" | "arena" | "layout"
  | "edit" | "inpaint" | "remove" | "outpaint"
  | "upscale" | "hd-restore" | "anime-real" | "video-upscale"
  | "convert";

export interface BuiltinMode {
  id: BuiltinModeId;
  label: string;
  workshop: WorkshopId;
  /** 后端提交端点（相对网关根路径） */
  endpoint: string;
  needsImage: boolean;
  needsMask: boolean;
  needsVideo: boolean;
  /** 支持第二张参考图（inpaint 的 ref_image） */
  needsRefImage: boolean;
  defaults: Record<string, string>;
}

export const BUILTIN_MODES: Record<BuiltinModeId, BuiltinMode> = {
  t2i: {
    id: "t2i", label: "文生图", workshop: "create", endpoint: "/api/jobs/t2i",
    needsImage: false, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: {
      engine: "krea2", model: "", prompt: "", negative_prompt: "", aspect_ratio: "9:16",
      megapixels: "1.0", batch_size: "1", steps: "8", cfg: "1.0",
      sampler_name: "euler", scheduler: "simple", seed: "",
    },
  },
  arena: {
    id: "arena", label: "模型对战", workshop: "create", endpoint: "/api/jobs/arena",
    needsImage: false, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: {
      engine: "krea2", models: "[]", prompt: "", negative_prompt: "", aspect_ratio: "9:16",
      megapixels: "1.0", steps: "8", cfg: "1.0", unified: "false", seed: "",
    },
  },
  layout: {
    id: "layout", label: "图文排版", workshop: "create", endpoint: "/api/jobs/layout",
    needsImage: false, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: { prompt: "", planner: "llm", layout_mode: "自动", output_language: "中文", width: "1024", height: "1536", steps: "25", cfg: "2.5", seed: "" },
  },
  edit: {
    id: "edit", label: "指令修图", workshop: "edit", endpoint: "/api/jobs/edit",
    needsImage: true, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: {
      model: "qwen-image-2.1", prompt: "", negative_prompt: "", size: "", quality: "fast",
      auto_optimize: "false", lora_consistency: "true", lora_consistency_strength: "0.7", seed: "",
    },
  },
  inpaint: {
    id: "inpaint", label: "局部重绘 · 画笔", workshop: "edit", endpoint: "/api/jobs/inpaint",
    needsImage: true, needsMask: true, needsVideo: false, needsRefImage: true,
    defaults: { prompt: "", engine: "qwen", quality: "fast", lora_strength: "0.35", mask_fill: "true", auto_optimize: "false", seed: "" },
  },
  remove: {
    id: "remove", label: "智能消除 · 画笔", workshop: "edit", endpoint: "/api/jobs/remove",
    needsImage: true, needsMask: true, needsVideo: false, needsRefImage: false,
    defaults: { prompt: "移除图像中的绿色区域", quality: "fast", lora_strength: "1.0", mask_fill: "true", seed: "" },
  },
  outpaint: {
    id: "outpaint", label: "智能扩图", workshop: "edit", endpoint: "/api/jobs/outpaint",
    needsImage: true, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: {
      prompt: "", pad_top: "0", pad_bottom: "0", pad_left: "0", pad_right: "0", unit: "百分比",
      max_side: "2048", quality: "fast", lora_strength: "0.7", seed: "",
    },
  },
  upscale: {
    id: "upscale", label: "超清放大", workshop: "style", endpoint: "/api/jobs/upscale",
    needsImage: true, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: { algorithm: "seedvr2", scale: "2", prompt: "", seed: "" },
  },
  "hd-restore": {
    id: "hd-restore", label: "老照片修复", workshop: "style", endpoint: "/api/jobs/hd-restore",
    needsImage: true, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: { target_long: "4096", color: "none", blur: "1", steps: "1", seed: "" },
  },
  "anime-real": {
    id: "anime-real", label: "二次元转写实", workshop: "style", endpoint: "/api/jobs/anime-real",
    needsImage: true, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: {
      prompt: "transform the image to realistic photograph", negative_prompt: "",
      megapixels: "1.5", steps: "8", cfg: "1.0", seed: "",
    },
  },
  "video-upscale": {
    id: "video-upscale", label: "视频超分", workshop: "style", endpoint: "/api/jobs/video-upscale",
    needsImage: false, needsMask: false, needsVideo: true, needsRefImage: false,
    defaults: { scale: "2", fps: "24", format: "mp4", codec: "h264", seed: "" },
  },
  convert: {
    id: "convert", label: "无损格式转换", workshop: "convert", endpoint: "/api/convert",
    needsImage: true, needsMask: false, needsVideo: false, needsRefImage: false,
    defaults: { format: "WEBP", mode: "按质量", quality: "90", subfolder: "批量导出", naming: "保持原文件名" },
  },
};

export const BUILTIN_MODE_LIST = Object.values(BUILTIN_MODES);
export const MODE_WORKSHOP: Record<string, WorkshopId> = Object.fromEntries(BUILTIN_MODE_LIST.map((m) => [m.id, m.workshop])) as Record<string, WorkshopId>;
export function workshopModes(workshop: WorkshopId): BuiltinMode[] {
  return BUILTIN_MODE_LIST.filter((m) => m.workshop === workshop);
}
export function isPackMode(modeId: string): boolean {
  return modeId.startsWith("pack:");
}
export function packIdOf(modeId: string): string {
  return modeId.slice("pack:".length);
}

const PREFERRED_EDIT_PACKS: Record<string, string> = { edit: "k2-edit-v2", inpaint: "k2-inpaint" };

export function packForMode(packs: WorkflowPack[], modeId: string): WorkflowPack | undefined {
  if (isPackMode(modeId)) return packs.find((pack) => pack.id === packIdOf(modeId));
  return packs.findLast((pack) => pack.mode === modeId)
    ?? packs.find((pack) => pack.id === PREFERRED_EDIT_PACKS[modeId]);
}

export function builtinModeFor(modeId: string): BuiltinMode | null {
  return BUILTIN_MODES[modeId.replace(/^legacy:/, "") as BuiltinModeId] ?? null;
}

// ---------- 动态工作流包 ----------

export type PackParamType =
  | "image" | "video" | "model" | "prompt" | "text"
  | "int" | "float" | "seed" | "bool" | "select";

export interface PackParamOption {
  value: string | number | boolean;
  label?: string;
}

export interface PackParam {
  name: string;
  type: PackParamType;
  label: string;
  required?: boolean;
  advanced?: boolean;
  hint?: string;
  showOn?: string[];
  min?: number;
  max?: number;
  step?: number;
  options?: PackParamOption[];
  default?: string | number | boolean;
  family?: string;
}

export interface WorkflowPackVariant {
  id: string;
  label: string;
  family?: string | null;
}

export interface WorkflowPack {
  id: string;
  mode: string;
  label: string;
  description?: string;
  /** 后端 manifest.group：gen / create / post */
  group?: string;
  /** 可选的显式归类元数据 */
  category?: string;
  workshop?: string;
  family?: string | null;
  outputType?: "image" | "video";
  compare?: boolean;
  params: PackParam[];
  variants: WorkflowPackVariant[];
  revision?: string;
}

export interface WorkflowPackList {
  packs: WorkflowPack[];
  errors?: Array<{ id: string; error: string }>;
}

const EXPLICIT_WORKSHOP: Record<string, WorkshopId> = {
  create: "create", "生成": "create", "文生图": "create",
  edit: "edit", "修图": "edit", "编辑": "edit",
  style: "style", "风格": "style", "修复": "style",
  convert: "convert", "转换": "convert",
};

const STYLE_RE = /放大|修复|超分|超清|写实|漫转|增强|upscale|restore|enhance|hd/i;
const CONVERT_RE = /转换|压缩|convert|resize|缩放/i;

/** 将 /api/workflow-packs 的动态包按元数据归类到 4 个工坊之一。 */
export function classifyPackToWorkshop(pack: WorkflowPack): WorkshopId {
  for (const raw of [pack.workshop, pack.category]) {
    const key = String(raw ?? "").trim().toLowerCase();
    if (key && EXPLICIT_WORKSHOP[key]) return EXPLICIT_WORKSHOP[key];
  }
  if (pack.mode && pack.mode in MODE_WORKSHOP) return MODE_WORKSHOP[pack.mode];
  const text = `${pack.label ?? ""} ${pack.description ?? ""} ${pack.mode ?? ""}`;
  if (CONVERT_RE.test(text)) return "convert";
  if (/重绘|修图|编辑|分割/.test(pack.label)) return "edit";
  if (pack.group === "gen") return "create";
  if (STYLE_RE.test(text)) return "style";
  const types = new Set((pack.params ?? []).map((p) => p.type));
  if (types.has("video")) return "style";
  if (types.has("image")) return "edit";
  return pack.group === "post" ? "style" : "create";
}

export function visiblePackParams(pack: WorkflowPack | null, variant: string): PackParam[] {
  return (pack?.params ?? []).filter((param) => !param.showOn?.length || param.showOn.includes(variant));
}

export function packDefaultForm(pack: WorkflowPack, variantId: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of visiblePackParams(pack, variantId)) {
    if (p.type === "image" || p.type === "video") continue;
    if (p.default !== undefined) out[p.name] = String(p.default);
  }
  return out;
}

export interface ModeOption {
  id: string;
  label: string;
  pack?: WorkflowPack;
}

// ---------- 作业 / 历史 / 目录 ----------

export type JobStatus = "queued" | "submitting" | "uploading" | "running" | "completed" | "error" | (string & {});

export interface MediaItem {
  rel?: string;
  url?: string;
  file_url?: string;
  preview_url?: string;
  thumb_url?: string;
  filename?: string;
  subfolder?: string;
  kind?: string;
  size?: number;
  source?: string;
  source_size?: number;
  error?: string;
}

export interface StudioJob {
  job_id: string;
  batch_id?: string;
  mode?: string;
  kind?: string;
  model?: string;
  seed?: number;
  status: JobStatus;
  created_at?: number;
  started_at?: number | null;
  finished_at?: number | null;
  elapsed_sec?: number;
  data?: MediaItem[] | null;
  error?: string | null;
  optimized_prompt?: string;
  meta?: Record<string, unknown>;
}

export interface HistoryItem {
  rel: string;
  filename: string;
  subfolder?: string;
  kind?: string;
  size: number;
  mtime: number;
  url: string;
  preview_url: string;
  thumb_url: string;
  cdn_url?: string;
}

export interface CatalogFamily {
  id: string;
  label?: string;
  kind?: string;
  defaultModel?: string;
  note?: string;
}

export interface CatalogModel {
  id: string;
  family?: string;
  name?: string;
  summary?: string;
  style?: string[];
  stars?: number;
  sizeGb?: number;
  precision?: string;
  file?: string;
  variants?: Array<{ file?: string; precision?: string; sizeGb?: number }>;
  default?: Record<string, unknown>;
}

/** 后端 t2i/arena 的 model 字段需要 ComfyUI 模型文件路径，而非目录 id。 */
export function modelFileOf(m: CatalogModel): string {
  if (m.file) return m.file;
  return (m.variants ?? []).map((v) => v.file).find(Boolean) ?? m.id;
}

export interface CatalogData {
  version?: number;
  families?: CatalogFamily[];
  models?: CatalogModel[];
  availability?: { models: Record<string, boolean>; files: Record<string, boolean> } | null;
}

export interface PromptTemplate {
  id: string;
  category?: string;
  title?: string;
  note?: string;
  text: string;
}

export interface WorkflowGuide {
  title?: string;
  tagline?: string;
  overview?: string;
  pros?: string[];
  cons?: string[];
  tips?: string[];
  videos?: Array<{ title?: string; url?: string; date?: string }>;
}

export interface GatewayStatus {
  comfy_state?: string;
  active_gpu_models?: string[];
  queue_running?: number;
  queue_pending?: number;
  oss?: { enabled?: boolean; synced_count?: number; pending_count?: number };
}

/** 网关返回的相对地址（./files/... 或 /files/...）转成可直接访问的网关 URL。 */
export function gwFileUrl(p: string | undefined): string {
  if (!p) return "";
  if (p.startsWith("http") || p.startsWith("/upstream/")) return p;
  return `${IMAGE_GW}/${p.replace(/^\.?\//, "")}`;
}
