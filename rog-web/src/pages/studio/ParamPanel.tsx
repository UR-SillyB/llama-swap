import {
  ImagePlus,
  Loader2,
  Sparkles,
  WandSparkles,
  X,
} from "lucide-react";
import type { BuiltinMode, CatalogData, WorkflowPack } from "./studioTypes";
import { FilePicker, NumField, Pills, Section } from "./ParamControls";
import {
  AdvancedSection,
  ArenaModels,
  ConvertSection,
  PackParamsSection,
  PackVariantSection,
} from "./ParamPanelFields";

const ASPECTS = ["1:1", "3:4", "4:3", "16:9", "9:16"];
const PROMPT_MODES = new Set(["t2i", "arena", "layout", "edit", "inpaint", "remove", "outpaint", "anime-real", "upscale"]);
const QWEN_QUALITY_MODES = new Set(["edit", "inpaint", "remove", "outpaint"]);

export interface ParamPanelProps {
  modeId: string;
  mode: BuiltinMode | null;
  pack: WorkflowPack | null;
  variant: string;
  onVariantChange: (v: string) => void;
  form: Record<string, string>;
  setField: (key: string, value: string) => void;
  packFiles: Record<string, File | null>;
  canvasFields: Array<string | undefined>;
  onPackFile: (name: string, file: File | null) => void;
  submitting: boolean;
  canSubmit: boolean;
  submitLabel: string;
  onSubmit: () => void;
  onOptimizePrompt: () => void;
  optimizing: boolean;
  onOpenTemplates: () => void;
  onOpenModels: (name?: string, family?: string) => void;
  catalog: CatalogData | null;
  refImageUrl?: string | null;
  onPickRefImage?: (file: File | null) => void;
}

export function ParamPanel(props: ParamPanelProps) {
  const { mode, pack, modeId } = props;
  const isConvert = modeId === "convert";
  const showPrompt = !pack && mode !== null && PROMPT_MODES.has(mode.id);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 overflow-y-auto space-y-4 pr-1 pb-2">
        {pack && <PackVariantSection pack={pack} variant={props.variant} onVariantChange={props.onVariantChange} />}
        {showPrompt && mode && (
          <Section title="提示词">
            <textarea
              value={props.form.prompt ?? ""}
              onChange={(e) => props.setField("prompt", e.target.value)}
              rows={4}
              placeholder={mode.id === "layout" ? "描述画面内容与要渲染的文字..." : "描述你想要的画面..."}
              className="w-full rounded-lg border border-border bg-surface-sunken px-3 py-2 text-[13px] leading-relaxed placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-ring/40 resize-y"
            />
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                onClick={props.onOptimizePrompt}
                disabled={props.optimizing || !(props.form.prompt ?? "").trim()}
                className="flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[12px] text-primary hover:bg-primary/20 disabled:opacity-50 transition-colors"
              >
                {props.optimizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <WandSparkles className="h-3.5 w-3.5" />}
                优化提示词
              </button>
              <button
                type="button"
                onClick={props.onOpenTemplates}
                className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[12px] text-muted-foreground hover:text-foreground transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" />
                模板库
              </button>
            </div>
          </Section>
        )}

        {mode?.id === "t2i" && (
          <Section title="模型">
            <Pills
              options={[{ value: "krea2", label: "Krea2" }, { value: "moss", label: "MOSS" }]}
              value={props.form.engine ?? "krea2"}
              onChange={(v) => props.setField("engine", v)}
            />
            <button
              type="button"
              onClick={() => props.onOpenModels()}
              className="mt-2 w-full flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-sunken px-3 py-2 text-[12px] hover:border-border-strong transition-colors"
            >
              <span className="truncate text-muted-foreground">
                {props.form.model ? props.form.model : "默认模型（留空自动选择）"}
              </span>
              <span className="text-primary shrink-0">选择模型</span>
            </button>
          </Section>
        )}

        {mode?.id === "arena" && (
            <ArenaModels catalog={props.catalog} form={props.form} setField={props.setField} onOpenModels={() => props.onOpenModels()} />
        )}

        {mode?.id === "edit" && (
          <Section title="模型">
            <p className="text-[12px] text-muted-foreground">
              工作流模型：<span className="font-medium text-foreground">Qwen-Image-2.1</span>（后端唯一支持）
            </p>
          </Section>
        )}

        {mode && (mode.id === "t2i" || mode.id === "arena") && (
          <Section title="画面比例 / 尺寸">
            <Pills
              options={ASPECTS.map((a) => ({ value: a, label: a }))}
              value={props.form.aspect_ratio ?? "9:16"}
              onChange={(v) => props.setField("aspect_ratio", v)}
            />
            <div className="mt-2">
              <Pills
                label="百万像素"
                options={[
                  { value: "0.5", label: "0.5MP" },
                  { value: "1.0", label: "1MP" },
                  { value: "1.5", label: "1.5MP" },
                  { value: "2.0", label: "2MP" },
                ]}
                value={props.form.megapixels ?? "1.0"}
                onChange={(v) => props.setField("megapixels", v)}
              />
            </div>
          </Section>
        )}

        {mode?.id === "layout" && (
          <Section title="画布与版式">
            <div className="grid grid-cols-2 gap-2">
              <NumField label="宽" value={props.form.width ?? "1024"} onChange={(v) => props.setField("width", v)} />
              <NumField label="高" value={props.form.height ?? "1536"} onChange={(v) => props.setField("height", v)} />
            </div>
            <div className="mt-2">
              <Pills
                label="版式"
                options={["自动", "横版横幅", "竖版海报", "九宫格"].map((m) => ({ value: m, label: m }))}
                value={props.form.layout_mode ?? "自动"}
                onChange={(v) => props.setField("layout_mode", v)}
              />
            </div>
          </Section>
        )}

        {mode && QWEN_QUALITY_MODES.has(mode.id) && (
          <Section title="质量">
            <Pills
              options={[{ value: "fast", label: "快速" }, { value: "hq", label: "高质" }]}
              value={props.form.quality ?? "fast"}
              onChange={(v) => props.setField("quality", v)}
            />
          </Section>
        )}

        {(mode?.id === "inpaint" || mode?.id === "remove") && (
          <Section title={mode.id === "inpaint" ? "局部重绘控制" : "智能消除控制"}>
            {mode.id === "inpaint" && (
              <div className="mb-2.5">
                <Pills
                  label="重绘引擎"
                  options={[
                    { value: "qwen", label: "Qwen 2.1" },
                    { value: "zimage", label: "Z-Image" },
                  ]}
                  value={props.form.engine ?? "qwen"}
                  onChange={(v) => props.setField("engine", v)}
                />
              </div>
            )}
            <div>
              <div className="flex items-center justify-between text-[11px] text-subtle-foreground mb-1">
                <span>{mode.id === "inpaint" ? "一致性 LoRA 强度（越低改动越明显）" : "消除 LoRA 强度"}</span>
                <span className="tabular-nums font-mono">{props.form.lora_strength ?? (mode.id === "inpaint" ? "0.35" : "1.0")}</span>
              </div>
              <input
                type="range"
                min={0}
                max={mode.id === "inpaint" ? 1.2 : 1.5}
                step={0.05}
                value={props.form.lora_strength ?? (mode.id === "inpaint" ? "0.35" : "1.0")}
                onChange={(e) => props.setField("lora_strength", e.target.value)}
                className="w-full accent-[var(--primary)]"
              />
            </div>
            <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={(props.form.mask_fill ?? "true") !== "false"}
                onChange={(e) => props.setField("mask_fill", e.target.checked ? "true" : "false")}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              <span>遮罩区域预填充（擦除原有内容后再重绘）</span>
            </label>
          </Section>
        )}

        {mode?.id === "outpaint" && (
          <Section title="扩展幅度">
            <div className="grid grid-cols-2 gap-2">
              <NumField label="上" value={props.form.pad_top ?? "0"} onChange={(v) => props.setField("pad_top", v)} />
              <NumField label="下" value={props.form.pad_bottom ?? "0"} onChange={(v) => props.setField("pad_bottom", v)} />
              <NumField label="左" value={props.form.pad_left ?? "0"} onChange={(v) => props.setField("pad_left", v)} />
              <NumField label="右" value={props.form.pad_right ?? "0"} onChange={(v) => props.setField("pad_right", v)} />
            </div>
            <div className="mt-2">
              <Pills
                label="单位"
                options={[{ value: "百分比", label: "百分比" }, { value: "像素", label: "像素" }]}
                value={props.form.unit ?? "百分比"}
                onChange={(v) => props.setField("unit", v)}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-subtle-foreground">至少设置一个方向的扩展幅度。</p>
          </Section>
        )}

        {(mode?.id === "upscale" || mode?.id === "video-upscale") && (
          <Section title="放大倍数">
            <Pills
              options={[{ value: "2", label: "2x" }, { value: "3", label: "3x" }, { value: "4", label: "4x" }]}
              value={props.form.scale ?? "2"}
              onChange={(v) => props.setField("scale", v)}
            />
            {mode.id === "upscale" && (
              <div className="mt-2">
                <Pills
                  label="算法"
                  options={[
                    { value: "seedvr2", label: "SeedVR2" },
                    { value: "vosr2", label: "VOSR2" },
                    { value: "usd", label: "USD" },
                  ]}
                  value={props.form.algorithm ?? "seedvr2"}
                  onChange={(v) => props.setField("algorithm", v)}
                />
              </div>
            )}
            {mode.id === "video-upscale" && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <NumField label="输出帧率" value={props.form.fps ?? "24"} onChange={(v) => props.setField("fps", v)} />
                <NumField label="封装格式" value={props.form.format ?? "mp4"} onChange={(v) => props.setField("format", v)} />
              </div>
            )}
          </Section>
        )}

        {mode?.id === "hd-restore" && (
          <Section title="修复目标">
            <Pills
              label="输出长边"
              options={[
                { value: "2048", label: "2048" },
                { value: "4096", label: "4096" },
                { value: "8192", label: "8192" },
              ]}
              value={props.form.target_long ?? "4096"}
              onChange={(v) => props.setField("target_long", v)}
            />
            <div className="mt-2">
              <Pills
                label="色彩还原"
                options={[
                  { value: "none", label: "不校色" },
                  { value: "adain", label: "AdaIN" },
                  { value: "wavelet", label: "Wavelet" },
                ]}
                value={props.form.color ?? "none"}
                onChange={(v) => props.setField("color", v)}
              />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <NumField label="预模糊强度" value={props.form.blur ?? "1"} onChange={(v) => props.setField("blur", v)} />
              <NumField label="精修步数" value={props.form.steps ?? "1"} onChange={(v) => props.setField("steps", v)} />
            </div>
          </Section>
        )}

        {isConvert && <ConvertSection form={props.form} setField={props.setField} />}

        {mode?.id === "inpaint" && props.onPickRefImage && (
          <Section title="参考图（可选）">
            {props.refImageUrl ? (
              <div className="relative">
                <img src={props.refImageUrl} alt="参考图" className="h-24 w-full object-cover rounded-lg border border-border" />
                <button
                  type="button"
                  onClick={() => props.onPickRefImage?.(null)}
                  className="absolute right-1.5 top-1.5 rounded-md bg-black/55 p-1 text-white"
                  aria-label="移除参考图"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <FilePicker label="选择参考图" onPick={(f) => props.onPickRefImage?.(f)} icon={<ImagePlus className="h-3.5 w-3.5" />} />
            )}
          </Section>
        )}

        {pack && (
          <PackParamsSection
            pack={pack}
            variant={props.variant}
            form={props.form}
            setField={props.setField}
            packFiles={props.packFiles}
            onPackFile={props.onPackFile}
            canvasFields={props.canvasFields}
            onOpenModels={props.onOpenModels}
            onOpenTemplates={props.onOpenTemplates}
          />
        )}

        {!pack && <AdvancedSection mode={mode} form={props.form} setField={props.setField} />}
      </div>

      <div className="pt-2 border-t border-border bg-card sticky bottom-0">
        <button
          type="button"
          onClick={props.onSubmit}
          disabled={props.submitting || !props.canSubmit}
          className="w-full flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {props.submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {props.submitting ? "提交中..." : props.submitLabel}
        </button>
      </div>
    </div>
  );
}
