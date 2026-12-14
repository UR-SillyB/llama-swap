import { useState } from "react";
import { ChevronDown, Dice5, ImagePlus, Settings2, X } from "lucide-react";
import { cn } from "@/lib/format";
import type { BuiltinMode, CatalogData, PackParam, WorkflowPack } from "./studioTypes";
import { modelFileOf, visiblePackParams } from "./studioTypes";
import { FilePicker, NumField, Pills, Section } from "./ParamControls";

export function ConvertSection({ form, setField }: { form: Record<string, string>; setField: (k: string, v: string) => void }) {
  return (
    <Section title="转换目标">
      <Pills
        label="格式"
        options={["WEBP", "PNG", "JPG", "BMP", "GIF", "TIFF"].map((f) => ({ value: f, label: f }))}
        value={form.format ?? "WEBP"}
        onChange={(v) => setField("format", v)}
      />
      <div className="mt-3">
        <div className="flex items-center justify-between text-[11px] text-subtle-foreground mb-1">
          <span>质量（按质量压缩）</span>
          <span className="tabular-nums">{form.quality ?? "90"}</span>
        </div>
        <input
          type="range"
          min={1}
          max={100}
          value={form.quality ?? "90"}
          onChange={(e) => setField("quality", e.target.value)}
          className="w-full accent-[var(--primary)]"
        />
      </div>
      <div className="mt-2">
        <Pills
          label="模式"
          options={[{ value: "按质量", label: "按质量" }, { value: "按体积", label: "按体积" }]}
          value={form.mode ?? "按质量"}
          onChange={(v) => setField("mode", v)}
        />
      </div>
      <p className="mt-2 text-[11px] text-subtle-foreground">后端支持 WEBP / PNG / JPG / BMP / GIF / TIFF；AVIF 未包含在内。</p>
    </Section>
  );
}

export function AdvancedSection({
  mode, form, setField,
}: {
  mode: BuiltinMode | null;
  form: Record<string, string>;
  setField: (k: string, v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!mode) return null;
  const showBatch = mode.id === "t2i" || mode.id === "arena";
  const showNeg = !["upscale", "hd-restore", "outpaint", "video-upscale", "remove"].includes(mode.id);
  return (
    <section className="rounded-xl border border-border bg-surface-sunken">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-[12px] font-medium text-muted-foreground"
      >
        <Settings2 className="h-3.5 w-3.5" />
        高级参数
        <ChevronDown className={cn("ml-auto h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-2.5">
          {showNeg && (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-subtle-foreground">负向提示词</span>
              <textarea
                value={form.negative_prompt ?? ""}
                onChange={(e) => setField("negative_prompt", e.target.value)}
                rows={2}
                className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring/40 resize-none"
              />
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <SeedField value={form.seed ?? ""} onChange={(v) => setField("seed", v)} />
            {showBatch && <NumField label="生成张数" value={form.batch_size ?? "1"} min={1} max={12} onChange={(v) => setField("batch_size", v)} />}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <NumField label="步数" value={form.steps ?? ""} min={1} max={150} onChange={(v) => setField("steps", v)} />
            <NumField label="CFG" value={form.cfg ?? ""} step={0.1} onChange={(v) => setField("cfg", v)} />
            <NumField label="长边上限" value={form.max_side ?? ""} step={128} onChange={(v) => setField("max_side", v)} />
          </div>
        </div>
      )}
    </section>
  );
}

function SeedField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-subtle-foreground">Seed（留空随机）</span>
      <div className="flex gap-1">
        <input
          type="number"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="随机"
          className="min-w-0 flex-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring/40"
        />
        <button
          type="button"
          onClick={() => onChange(String(Math.floor(Math.random() * 2 ** 48)))}
          className="rounded-lg border border-border px-2 text-muted-foreground hover:text-foreground transition-colors"
          title="随机 Seed"
        >
          <Dice5 className="h-3.5 w-3.5" />
        </button>
      </div>
    </label>
  );
}

export function ArenaModels({
  catalog, form, setField, onOpenModels,
}: {
  catalog: CatalogData | null;
  form: Record<string, string>;
  setField: (k: string, v: string) => void;
  onOpenModels: () => void;
}) {
  const selected: string[] = (() => {
    try {
      const parsed = JSON.parse(form.models ?? "[]");
      return Array.isArray(parsed)
        ? parsed.map((x) => (typeof x === "string" ? x : String(x?.file ?? ""))).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  })();
  const toggle = (file: string) => {
    const next = selected.includes(file) ? selected.filter((x) => x !== file) : [...selected, file].slice(0, 12);
    setField("models", JSON.stringify(next));
  };
  const candidates = (catalog?.models ?? []).filter((m) => ["krea2", "moss"].includes(m.family ?? "")).slice(0, 12);
  return (
    <Section title="对战模型（至少 1 个）">
      <div className="flex gap-1.5 flex-wrap">
        {candidates.map((m) => {
          const file = modelFileOf(m);
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => toggle(file)}
              title={file}
              className={cn(
                "rounded-lg px-2 py-1 text-[11px] border transition-colors max-w-40 truncate",
                selected.includes(file)
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {m.name ?? m.id}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenModels}
          className="rounded-lg px-2 py-1 text-[11px] text-primary border border-primary/40 hover:bg-primary/10 transition-colors"
        >
          更多模型
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-subtle-foreground">已选 {selected.length} 个模型，将并行生成同种子对比图。</p>
    </Section>
  );
}

export function PackVariantSection({
  pack, variant, onVariantChange,
}: {
  pack: WorkflowPack;
  variant: string;
  onVariantChange: (v: string) => void;
}) {
  if (pack.variants.length <= 1) return null;
  return (
    <Section title="工作流变体">
      <Pills options={pack.variants.map((v) => ({ value: v.id, label: v.label }))} value={variant} onChange={onVariantChange} />
    </Section>
  );
}

export function PackParamsSection({
  pack, variant, form, setField, packFiles, onPackFile, canvasFields, onOpenModels, onOpenTemplates,
}: {
  pack: WorkflowPack;
  variant: string;
  form: Record<string, string>;
  setField: (k: string, v: string) => void;
  packFiles: Record<string, File | null>;
  onPackFile: (name: string, file: File | null) => void;
  canvasFields: Array<string | undefined>;
  onOpenModels: (name: string, family?: string) => void;
  onOpenTemplates: () => void;
}) {
  const visible = visiblePackParams(pack, variant).filter((p) => !canvasFields.includes(p.name));
  const basics = visible.filter((p) => !p.advanced);
  const advanced = visible.filter((p) => p.advanced);
  const renderField = (p: PackParam) => (
    <PackField
      key={p.name}
      p={p}
      value={form[p.name] ?? ""}
      file={packFiles[p.name] ?? null}
      onChange={(v) => setField(p.name, v)}
      onFile={(f) => onPackFile(p.name, f)}
      onOpenModels={() => onOpenModels(p.name, p.family)}
      onOpenTemplates={onOpenTemplates}
    />
  );
  return (
    <>
      <Section title="参数">
        <div className="space-y-2.5">
          {basics.map(renderField)}
        </div>
      </Section>
      {advanced.length > 0 && (
        <details className="rounded-xl border border-border bg-surface-sunken">
          <summary className="px-3 py-2 text-[12px] font-medium text-muted-foreground cursor-pointer">
            高级参数（{advanced.length}）
          </summary>
          <div className="px-3 pb-3 space-y-2.5">
            {advanced.map(renderField)}
          </div>
        </details>
      )}
    </>
  );
}

function PackField({
  p, value, file, onChange, onFile, onOpenModels, onOpenTemplates,
}: {
  p: PackParam;
  value: string;
  file: File | null;
  onChange: (v: string) => void;
  onFile: (f: File | null) => void;
  onOpenModels: () => void;
  onOpenTemplates: () => void;
}) {
  return (
    <div>
      <div className="flex items-baseline gap-1.5 mb-1">
        <span className="text-[11px] text-subtle-foreground">
          {p.label}
          {p.required && <span className="text-destructive ml-0.5">*</span>}
        </span>
        {p.hint && <span className="text-[10px] text-placeholder truncate">{p.hint}</span>}
        {p.type === "model" && (
          <button type="button" onClick={onOpenModels} className="ml-auto text-[11px] text-primary">选择模型</button>
        )}
        {p.type === "prompt" && p.name === "prompt" && (
          <button type="button" onClick={onOpenTemplates} className="ml-auto text-[11px] text-primary">模板库</button>
        )}
      </div>
      {(p.type === "prompt" || p.type === "text") && (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={p.type === "prompt" ? 3 : 1}
          className="w-full rounded-lg border border-border bg-surface-sunken px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring/40 resize-y"
        />
      )}
      {(p.type === "int" || p.type === "float" || p.type === "seed") && (
        <input
          type="number"
          value={value}
          min={p.min}
          max={p.max}
          step={p.step ?? (p.type === "float" ? 0.01 : 1)}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-border bg-surface-sunken px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring/40"
        />
      )}
      {p.type === "bool" && (
        <Pills options={[{ value: "true", label: "开" }, { value: "false", label: "关" }]} value={value || "false"} onChange={onChange} />
      )}
      {p.type === "select" && (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-border bg-surface-sunken px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring/40"
        >
          {p.default === undefined && <option value="">使用工作流默认值</option>}
          {(p.options ?? []).map((o, i) => (
            <option key={i} value={String(o.value ?? (o as unknown as { label: string }).label)}>
              {o.label ?? String(o.value)}
            </option>
          ))}
        </select>
      )}
      {p.type === "model" && (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={p.family ? `${p.family} 模型文件名` : "模型文件名"}
          className="w-full rounded-lg border border-border bg-surface-sunken px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring/40"
        />
      )}
      {(p.type === "image" || p.type === "video") && (
        file ? (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-sunken px-2.5 py-1.5">
            <span className="text-[12px] truncate flex-1">{file.name}</span>
            <button
              type="button"
              onClick={() => onFile(null)}
              className="text-subtle-foreground hover:text-destructive"
              aria-label="移除文件"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <FilePicker
            label={p.type === "video" ? "选择视频文件" : "选择图片"}
            onPick={onFile}
            icon={<ImagePlus className="h-3.5 w-3.5" />}
          />
        )
      )}
    </div>
  );
}
