import { useEffect, useMemo, useState } from "react";
import { BookOpen, Boxes, Search, Sparkles, X, Check, CircleAlert } from "lucide-react";
import { cn } from "@/lib/format";
import type { CatalogData, CatalogModel, PromptTemplate, WorkflowGuide } from "./studioTypes";

// ---------- 通用弹窗骨架 ----------

interface ModalProps {
  open: boolean;
  title: string;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}

export function Modal({ open, title, icon, onClose, children, wide }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} />
      <div
        className={cn(
          "relative flex flex-col max-h-[82vh] w-full rounded-2xl border border-border bg-card shadow-2xl",
          wide ? "max-w-3xl" : "max-w-xl",
        )}
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3 shrink-0">
          {icon}
          <h2 className="text-sm font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md p-1 text-subtle-foreground hover:text-foreground hover:bg-accent transition-colors"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

// ---------- 模型选择 ----------

interface ModelPickerModalProps {
  open: boolean;
  onClose: () => void;
  catalog: CatalogData | null;
  /** 限定可选的模型家族（如 t2i 只允许 krea2/moss） */
  families?: string[];
  onPick: (model: CatalogModel) => void;
}

export function ModelPickerModal({ open, onClose, catalog, families, onPick }: ModelPickerModalProps) {
  const [search, setSearch] = useState("");
  const [family, setFamily] = useState<string>("all");

  useEffect(() => {
    if (open) {
      setSearch("");
      setFamily("all");
    }
  }, [open]);

  const allFamilies = catalog?.families ?? [];
  const visibleFamilies = families ? allFamilies.filter((f) => families.includes(f.id)) : allFamilies;
  const models = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.models ?? []).filter((m) => {
      if (families && m.family && !families.includes(m.family)) return false;
      if (family !== "all" && m.family !== family) return false;
      if (!q) return true;
      return `${m.id} ${m.name ?? ""} ${m.summary ?? ""}`.toLowerCase().includes(q);
    });
  }, [catalog, search, family, families]);

  return (
    <Modal open={open} title="选择模型" icon={<Boxes className="h-4 w-4 text-primary" />} onClose={onClose} wide>
      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-subtle-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索模型名称 / 特点..."
            className="w-full rounded-lg border border-border bg-surface-sunken pl-8 pr-3 py-1.5 text-[13px] placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <div className="flex gap-1 flex-wrap">
          <FilterPill active={family === "all"} onClick={() => setFamily("all")} label="全部" />
          {visibleFamilies.map((f) => (
            <FilterPill key={f.id} active={family === f.id} onClick={() => setFamily(f.id)} label={f.label ?? f.id} />
          ))}
        </div>
      </div>
      <div className="space-y-2">
        {models.length === 0 && (
          <p className="text-[12px] text-subtle-foreground py-6 text-center">没有匹配的模型</p>
        )}
        {models.map((m) => {
          const installed = catalog?.availability?.models?.[m.id] ?? false;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onPick(m);
                onClose();
              }}
              className="w-full text-left rounded-xl border border-border bg-surface-sunken hover:border-primary/50 hover:bg-accent/40 transition-colors p-3 group"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[13px] font-semibold group-hover:text-link">{m.name ?? m.id}</span>
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{m.family}</span>
                <span
                  className={cn(
                    "flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px]",
                    installed ? "bg-success/15 text-success-fg" : "bg-warning/15 text-warning-fg",
                  )}
                >
                  {installed ? <Check className="h-3 w-3" /> : <CircleAlert className="h-3 w-3" />}
                  {installed ? "已就绪" : "未安装"}
                </span>
                {typeof m.sizeGb === "number" && (
                  <span className="text-[10px] text-subtle-foreground tabular-nums">{m.sizeGb.toFixed(1)} GB</span>
                )}
                {m.stars ? <span className="text-[10px] text-warning">{"★".repeat(Math.min(5, m.stars))}</span> : null}
              </div>
              {m.summary && <p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">{m.summary}</p>}
              {m.style && m.style.length > 0 && (
                <div className="mt-1.5 flex gap-1 flex-wrap">
                  {m.style.slice(0, 5).map((s) => (
                    <span key={s} className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-accent-foreground">{s}</span>
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

function FilterPill({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg px-2.5 py-1 text-[12px] border transition-colors",
        active ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

// ---------- 提示词模板库 ----------

interface PromptTemplatesModalProps {
  open: boolean;
  onClose: () => void;
  templates: PromptTemplate[];
  onPick: (text: string) => void;
}

export function PromptTemplatesModal({ open, onClose, templates, onPick }: PromptTemplatesModalProps) {
  const [category, setCategory] = useState("all");
  const categories = useMemo(
    () => ["all", ...Array.from(new Set(templates.map((t) => t.category ?? "未分类")))],
    [templates],
  );
  const visible = templates.filter((t) => category === "all" || (t.category ?? "未分类") === category);

  return (
    <Modal open={open} title="提示词模板库" icon={<Sparkles className="h-4 w-4 text-primary" />} onClose={onClose} wide>
      <div className="flex gap-1 flex-wrap mb-3">
        {categories.map((c) => (
          <FilterPill key={c} active={category === c} onClick={() => setCategory(c)} label={c === "all" ? "全部" : c} />
        ))}
      </div>
      <div className="space-y-2">
        {visible.length === 0 && <p className="text-[12px] text-subtle-foreground py-6 text-center">暂无模板</p>}
        {visible.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              onPick(t.text);
              onClose();
            }}
            className="w-full text-left rounded-xl border border-border bg-surface-sunken hover:border-primary/50 transition-colors p-3"
          >
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-link">{t.title ?? t.id}</span>
              {t.note && <span className="text-[10px] text-subtle-foreground truncate">{t.note}</span>}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground line-clamp-3 whitespace-pre-line">{t.text}</p>
          </button>
        ))}
      </div>
    </Modal>
  );
}

// ---------- 工作流指南 ----------

interface GuidesModalProps {
  open: boolean;
  onClose: () => void;
  guides: Record<string, WorkflowGuide>;
  /** 默认选中的指南 key（当前模式） */
  initialKey?: string;
}

export function GuidesModal({ open, onClose, guides, initialKey }: GuidesModalProps) {
  const keys = Object.keys(guides ?? {});
  const [active, setActive] = useState(initialKey ?? keys[0] ?? "");

  useEffect(() => {
    if (open) setActive(initialKey && guides[initialKey] ? initialKey : keys[0] ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const guide = guides[active];

  return (
    <Modal open={open} title="工作流指南" icon={<BookOpen className="h-4 w-4 text-primary" />} onClose={onClose} wide>
      <div className="flex gap-4 min-h-[320px]">
        <div className="w-36 shrink-0 space-y-1 border-r border-border pr-3">
          {keys.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setActive(k)}
              className={cn(
                "w-full text-left rounded-lg px-2.5 py-1.5 text-[12px] transition-colors",
                active === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
              )}
            >
              {guides[k].title ?? k}
            </button>
          ))}
          {keys.length === 0 && <p className="text-[11px] text-subtle-foreground">暂无指南</p>}
        </div>
        <div className="flex-1 min-w-0 space-y-3">
          {guide ? (
            <>
              <div>
                <h3 className="text-sm font-semibold">{guide.title ?? active}</h3>
                {guide.tagline && <p className="text-[12px] text-primary mt-0.5">{guide.tagline}</p>}
              </div>
              {guide.overview && <p className="text-[12px] text-muted-foreground leading-relaxed">{guide.overview}</p>}
              <GuideList title="优势" items={guide.pros} tone="success" />
              <GuideList title="局限" items={guide.cons} tone="warning" />
              <GuideList title="技巧" items={guide.tips} tone="info" />
              {guide.videos && guide.videos.length > 0 && (
                <div>
                  <p className="text-[12px] font-medium mb-1">参考视频</p>
                  <ul className="space-y-1">
                    {guide.videos.map((v, i) => (
                      <li key={i}>
                        <a href={v.url} target="_blank" rel="noreferrer" className="text-[11px] text-link hover:underline line-clamp-1">
                          {v.title ?? v.url}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <p className="text-[12px] text-subtle-foreground">选择左侧指南查看说明</p>
          )}
        </div>
      </div>
    </Modal>
  );
}

function GuideList({ title, items, tone }: { title: string; items?: string[]; tone: "success" | "warning" | "info" }) {
  if (!items || items.length === 0) return null;
  const color = tone === "success" ? "text-success-fg" : tone === "warning" ? "text-warning-fg" : "text-info-fg";
  return (
    <div>
      <p className={cn("text-[12px] font-medium mb-1", color)}>{title}</p>
      <ul className="space-y-0.5 list-disc pl-4">
        {items.map((item, i) => (
          <li key={i} className="text-[11px] text-muted-foreground leading-relaxed">{item}</li>
        ))}
      </ul>
    </div>
  );
}