import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Cpu,
  ExternalLink,
  FileImage,
  Images,
  MemoryStick,
  Palette,
  Sparkles,
  Wand2,
} from "lucide-react";
import { SpaceSidebar, type SpaceSidebarItem } from "@/components/layout/SpaceSidebar";
import { swapApi } from "@/lib/api";
import { cn } from "@/lib/format";
import { usePlatformStore } from "@/stores/platform";
import { StudioCanvas } from "./StudioCanvas";
import { ParamPanel } from "./ParamPanel";
import { GalleryView } from "./GalleryView";
import { GuidesModal, ModelPickerModal, PromptTemplatesModal } from "./StudioModals";
import { useStudioData } from "./useStudioData";
import { useStudioSession } from "./useStudioSession";
import type { ModeOption, StudioView, WorkshopId } from "./studioTypes";
import { WORKSHOPS, classifyPackToWorkshop, gwFileUrl, modelFileOf, packForMode, workshopModes } from "./studioTypes";

const WORKSHOP_ICONS: Record<WorkshopId, typeof Sparkles> = {
  create: Sparkles,
  edit: Wand2,
  style: Palette,
  convert: FileImage,
};

export function StudioPage() {
  const pushToast = usePlatformStore((s) => s.pushToast);
  const {
    status, packs, packsLoading, catalog, history, templates, guides, historyLoading,
    refreshStatus, refreshHistory, loadTemplates, loadGuides,
  } = useStudioData();

  const [view, setView] = useState<StudioView>("create");
  const [freeing, setFreeing] = useState(false);
  const [modal, setModal] = useState<null | "models" | "templates" | "guides">(null);
  const [modelField, setModelField] = useState<{ name: string; family?: string }>({ name: "model" });

  const onModeTarget = useCallback((target: "edit" | "upscale" | "remove") => {
    setView(target === "upscale" ? "style" : "edit");
  }, []);

  const s = useStudioSession({ packs, packsLoading, pushToast, refreshHistory, onModeTarget });
  const { modeId, onModeChange } = s;

  const workshop = view === "gallery" ? "create" : view;
  const modeOptions: ModeOption[] = useMemo(() => {
    const claimed = new Set<string>();
    const builtin = workshopModes(workshop).flatMap((m): ModeOption[] => {
      const pack = packForMode(packs, m.id);
      if (!pack) return [{ id: m.id, label: m.label }];
      claimed.add(pack.id);
      const entry = { id: m.id, label: pack.label, pack };
      if (m.id === "edit") return [entry, { id: "legacy:edit", label: "Qwen 指令修图" }];
      if (m.id === "inpaint") return [entry, { id: "legacy:inpaint", label: "Qwen / Z-Image 局部重绘" }];
      return [entry];
    });
    const dynamic = packs
      .filter((p) => !claimed.has(p.id) && classifyPackToWorkshop(p) === workshop)
      .map((p) => ({ id: `pack:${p.id}`, label: p.label, pack: p }));
    return [...builtin, ...dynamic];
  }, [workshop, packs]);

  useEffect(() => {
    if (view === "gallery" || modeOptions.some((o) => o.id === modeId)) return;
    if (modeOptions[0]) onModeChange(modeOptions[0].id);
  }, [view, modeId, modeOptions, onModeChange]);

  const freeVram = async () => {
    const models = (status?.active_gpu_models ?? []).filter((id) => !/-gateway$/i.test(id));
    if (models.length === 0) return;
    setFreeing(true);
    try {
      for (const id of models) await swapApi.unloadModel(id);
      pushToast({ type: "success", title: "已释放空闲 LLM 显存", description: models.join(", ") });
      refreshStatus();
    } catch (err) {
      pushToast({ type: "error", title: "释放显存失败", description: (err as Error).message });
    } finally {
      setFreeing(false);
    }
  };

  const downloadItem = (item: { file_url?: string; url?: string; rel?: string; filename?: string }) => {
    const base = gwFileUrl(item.file_url ?? item.url ?? item.rel);
    const a = document.createElement("a");
    a.href = base.includes("?") ? `${base}&download=1` : `${base}?download=1`;
    a.download = item.filename ?? "";
    a.click();
  };

  const activeLlm = (status?.active_gpu_models ?? []).filter((id) => !/-gateway$/i.test(id));
  const comfyReady = status?.comfy_state === "ready";

  const sidebarItems: SpaceSidebarItem[] = [
    ...WORKSHOPS.map((w) => ({
      key: w.id,
      label: w.label,
      icon: WORKSHOP_ICONS[w.id],
      active: view === w.id,
      onClick: () => setView(w.id),
      title: w.desc,
    })),
    {
      key: "gallery",
      label: "作品库",
      icon: Images,
      active: view === "gallery",
      onClick: () => setView("gallery"),
      badge:
        history.length > 0 ? (
          <span className="ml-auto rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary tabular-nums">
            {history.length}
          </span>
        ) : undefined,
    },
  ];

  const sidebarFooter = (
    <>
      <div className="flex items-center gap-2 text-xs">
        <Cpu className={cn("h-3.5 w-3.5 shrink-0", comfyReady ? "text-success" : "text-subtle-foreground")} />
        <span className="truncate font-medium">{comfyReady ? "ComfyUI 运行中" : "ComfyUI 待命"}</span>
      </div>
      {activeLlm.length > 0 && (
        <button
          type="button"
          disabled={freeing}
          onClick={() => void freeVram()}
          className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
        >
          <MemoryStick className="h-3.5 w-3.5" />
          {freeing ? "正在释放..." : `释放 LLM (${activeLlm.length})`}
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          loadGuides();
          setModal("guides");
        }}
        className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
      >
        <BookOpen className="h-3.5 w-3.5" />
        工作流指南
      </button>
      <a
        href="/comfyui/"
        target="_blank"
        rel="noreferrer"
        className="w-full flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] text-link hover:underline"
      >
        原生 ComfyUI
        <ExternalLink className="h-3 w-3" />
      </a>
    </>
  );

  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-0 lg:flex-none lg:h-[calc(100dvh-3.5rem)] lg:overflow-hidden">
      <SpaceSidebar title="图像与视频" items={sidebarItems} footer={sidebarFooter} />

      <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0 p-3 sm:p-4 max-w-[1680px]">
        {view === "gallery" ? (
          <GalleryView
            items={history}
            loading={historyLoading}
            onRefresh={refreshHistory}
            onSendTo={(item, target) => s.sendToMode(item, target)}
          />
        ) : (
          <>
            <StudioCanvas
              modeId={s.modeId}
              modeOptions={modeOptions}
              onModeChange={s.onModeChange}
              needsImage={s.needsImage}
              needsVideo={s.needsVideo}
              needsMask={s.needsMask}
              compare={s.pack?.compare ?? s.needsImage}
              activeJob={s.activeJob}
              results={s.results}
              jobError={s.jobError}
              source={s.source}
              sourceVideo={s.sourceVideo}
              onPickImage={(file) => {
                s.setSource({ file, url: URL.createObjectURL(file), name: file.name });
                s.setSourceVideo(null);
                s.resetResults();
              }}
              onPickVideo={(file) => {
                s.setSourceVideo(file);
                s.setSource(null);
                s.resetResults();
              }}
              onPickMany={(files) => s.setConvertFiles(files)}
              maskRef={s.maskRef}
              filmstrip={history}
              onFilmstripSelect={(item) => {
                if (s.mode?.id === "convert") {
                  pushToast({ type: "info", title: "批量转换请使用拖拽或上传添加文件", description: item.filename });
                } else if (s.needsImage && item.kind !== "video") {
                  s.loadAsSource(item);
                } else {
                  pushToast({ type: "info", title: "当前模式无需图片输入", description: item.filename });
                }
              }}
              onClear={s.clearCanvas}
              onRepaintMask={s.resetResults}
              onSendTo={(target) => {
                const first = s.results[0];
                if (first?.rel) s.sendToMode(first, target);
              }}
              onDownload={downloadItem}
            />
            <aside className="w-full lg:w-[328px] shrink-0 lg:h-full lg:min-h-0 rounded-2xl border border-border bg-card p-3 lg:overflow-hidden flex flex-col">
              <ParamPanel
                modeId={s.modeId}
                mode={s.mode}
                pack={s.pack}
                variant={s.variant}
                onVariantChange={s.onVariantChange}
                form={s.form}
                setField={s.setField}
                packFiles={s.packFiles}
                canvasFields={[s.primaryInput?.name, s.brushMask?.name]}
                onPackFile={(name, file) => s.setPackFiles((p) => ({ ...p, [name]: file }))}
                submitting={s.submitting}
                canSubmit={s.canSubmit}
                submitLabel={s.modeId === "convert" ? "立即转换" : "开始生成"}
                onSubmit={() => void s.submit()}
                onOptimizePrompt={() => void s.optimizePrompt()}
                optimizing={s.optimizing}
                onOpenTemplates={() => {
                  loadTemplates();
                  setModal("templates");
                }}
                onOpenModels={(name = "model", family) => {
                  setModelField({ name, family });
                  setModal("models");
                }}
                catalog={catalog}
                refImageUrl={s.refImage?.url ?? null}
                onPickRefImage={(file) => s.setRefImage(file ? { file, url: URL.createObjectURL(file), name: file.name } : null)}
              />
            </aside>
          </>
        )}
      </div>

      <ModelPickerModal
        open={modal === "models"}
        onClose={() => setModal(null)}
        catalog={catalog}
        families={modelField.family ? [modelField.family] : s.modeId === "t2i" || s.modeId === "arena" ? ["krea2", "moss"] : undefined}
        onPick={(m) => {
          if (s.mode?.id === "t2i") {
            if (m.family === "moss") s.setField("engine", "moss");
            else if (m.family === "krea2") s.setField("engine", "krea2");
          }
          s.setField(modelField.name, modelFileOf(m));
        }}
      />
      <PromptTemplatesModal
        open={modal === "templates"}
        onClose={() => setModal(null)}
        templates={templates}
        onPick={(text) => s.setField("prompt", text)}
      />
      <GuidesModal open={modal === "guides"} onClose={() => setModal(null)} guides={guides} initialKey={s.pack?.mode ?? s.mode?.id ?? s.modeId} />
    </div>
  );
}
