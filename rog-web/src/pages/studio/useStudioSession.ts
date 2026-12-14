import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { studioApi } from "@/lib/api";
import type { MaskCanvasHandle } from "./MaskCanvas";
import type { BuiltinMode, MediaItem, StudioJob, WorkflowPack } from "./studioTypes";
import {
  BUILTIN_MODES, builtinModeFor, gwFileUrl, packDefaultForm, packForMode, visiblePackParams,
} from "./studioTypes";
import {
  buildBuiltinFormData,
  buildPackFormData,
  validateSubmission,
  type SubmitContext,
  type SubmitSource,
} from "./studioSubmit";

export type ToastFn = (toast: { type: "info" | "success" | "error"; title: string; description?: string }) => void;

/** Studio 会话状态：表单、素材、作业轮询与提交逻辑。 */
export function useStudioSession(opts: {
  packs: WorkflowPack[];
  packsLoading: boolean;
  pushToast: ToastFn;
  refreshHistory: () => void;
  onModeTarget: (target: "edit" | "upscale" | "remove") => void;
}) {
  const { packs, packsLoading, pushToast, refreshHistory, onModeTarget } = opts;

  const [modeId, setModeId] = useState("t2i");
  const [variant, setVariant] = useState("default");
  const [form, setForm] = useState<Record<string, string>>({ ...BUILTIN_MODES.t2i.defaults });
  const [formPackId, setFormPackId] = useState<string>();

  const [source, setSource] = useState<{ file?: File | null; rel?: string | null; url: string; name: string } | null>(null);
  const [sourceVideo, setSourceVideo] = useState<File | null>(null);
  const [refImage, setRefImage] = useState<{ file?: File | null; rel?: string | null; url: string; name: string } | null>(null);
  const [convertFiles, setConvertFiles] = useState<File[]>([]);
  const [packFiles, setPackFiles] = useState<Record<string, File | null>>({});
  const maskRef = useRef<MaskCanvasHandle | null>(null);

  const [runIds, setRunIds] = useState<string[]>([]);
  const [jobs, setJobs] = useState<Record<string, StudioJob>>({});
  const [directResults, setDirectResults] = useState<MediaItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [optimizing, setOptimizing] = useState(false);

  const pack = packForMode(packs, modeId) ?? null;
  const mode: BuiltinMode | null = pack ? null : builtinModeFor(modeId);
  const packParams = visiblePackParams(pack, variant);
  const brushMask = pack?.id === "k2-inpaint" ? packParams.find((p) => p.name === "mask") : undefined;
  const primaryInput = packParams.find((p) => p.type === "image" && p !== brushMask)
    ?? packParams.find((p) => p.type === "video");
  const needsImage = primaryInput?.type === "image" || Boolean(mode?.needsImage);
  const needsVideo = primaryInput?.type === "video" || Boolean(mode?.needsVideo);
  const needsMask = Boolean(brushMask || mode?.needsMask);
  const waitingForPack = packsLoading || pack?.id !== formPackId;

  const activeJob = useMemo(
    () => runIds.map((id) => jobs[id]).find((j) => j && j.status !== "completed" && j.status !== "error") ?? null,
    [runIds, jobs],
  );
  const results: MediaItem[] = useMemo(
    () => runIds.flatMap((id) => jobs[id]?.data ?? []).filter((r) => !r.error),
    [runIds, jobs],
  );
  const jobError = useMemo(() => runIds.map((id) => jobs[id]?.error).find(Boolean) ?? null, [runIds, jobs]);
  const shownResults = directResults.length > 0 ? directResults : results;

  const setField = useCallback((key: string, value: string) => setForm((f) => ({ ...f, [key]: value })), []);

  const applyModeDefaults = useCallback(
    (nextModeId: string) => {
      const p = packForMode(packs, nextModeId);
      setFormPackId(p?.id);
      if (p) {
        const nextVariant = p.variants[0].id;
        setVariant(nextVariant);
        setForm(packDefaultForm(p, nextVariant));
      } else {
        const m = builtinModeFor(nextModeId);
        setVariant("default");
        setForm(m ? { ...m.defaults } : {});
      }
      setRunIds([]);
      setJobs({});
      setDirectResults([]);
      setConvertFiles([]);
      setPackFiles({});
      setRefImage(null);
      maskRef.current?.clear();
    },
    [packs],
  );

  const onModeChange = useCallback(
    (id: string) => {
      setModeId(id);
      applyModeDefaults(id);
    },
    [applyModeDefaults],
  );

  useEffect(() => {
    if (pack?.id !== formPackId) applyModeDefaults(modeId);
  }, [pack, formPackId, modeId, applyModeDefaults]);

  const onVariantChange = (nextVariant: string) => {
    if (!pack || nextVariant === variant) return;
    const shared = visiblePackParams(pack, nextVariant).filter((p) => packParams.includes(p));
    setForm((current) => {
      const next = packDefaultForm(pack, nextVariant);
      for (const { name } of shared) if (name in current) next[name] = current[name];
      return next;
    });
    setPackFiles((current) => Object.fromEntries(shared.filter((p) => p.name in current).map((p) => [p.name, current[p.name]])));
    setVariant(nextVariant);
    setRunIds([]);
    setJobs({});
    setDirectResults([]);
    maskRef.current?.clear();
  };

  // 作业轮询
  useEffect(() => {
    if (runIds.length === 0) return;
    let pending = runIds;
    let cancelled = false;
    let timer: number;
    const tick = async () => {
      const ids = pending;
      const snaps = await Promise.allSettled(ids.map((id) => studioApi.getJob(id)));
      if (cancelled) return;
      const updates: Record<string, StudioJob> = {};
      pending = ids.filter((id, i) => {
        const snap = snaps[i];
        if (snap.status === "rejected") return true;
        const job = snap.value as unknown as StudioJob;
        updates[id] = job;
        return job.status !== "completed" && job.status !== "error";
      });
      setJobs((prev) => ({ ...prev, ...updates }));
      if (pending.length > 0) timer = window.setTimeout(() => void tick(), 1600);
    };
    void tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [runIds]);

  const allDone =
    runIds.length > 0 &&
    runIds.every((id) => jobs[id] && (jobs[id].status === "completed" || jobs[id].status === "error"));
  useEffect(() => {
    if (allDone) refreshHistory();
  }, [allDone, refreshHistory]);

  const submitContext: SubmitContext = useMemo(
    () => ({
      source,
      refImage,
      sourceVideo,
      convertFiles,
      getMaskBlob: () => maskRef.current?.exportMaskBlob() ?? Promise.resolve(null),
    }),
    [source, refImage, sourceVideo, convertFiles],
  );

  const fail = useCallback(
    (msg: string) => {
      pushToast({ type: "error", title: msg });
      return false;
    },
    [pushToast],
  );

  const submit = useCallback(async () => {
    if (submitting || activeJob || waitingForPack) return;
    setSubmitting(true);
    try {
      if (pack) {
        const inputs: Record<string, SubmitSource | null> = Object.fromEntries(
          Object.entries(packFiles).map(([name, file]) => [name, { file }]),
        );
        if (primaryInput) {
          inputs[primaryInput.name] = primaryInput.type === "image" ? source : { file: sourceVideo };
        }
        if (brushMask) {
          if (!source) { fail("请先上传原图"); return; }
          const blob = await submitContext.getMaskBlob();
          if (!blob) { fail("请先用画笔涂抹要处理的区域"); return; }
          inputs[brushMask.name] = { file: new File([blob], "mask.png", { type: "image/png" }) };
        }
        const fd = buildPackFormData(pack, variant, form, inputs, fail);
        if (!fd) return;
        const resp = (await studioApi.submitJob(`/api/jobs/pack/${encodeURIComponent(pack.id)}`, fd)) as unknown as StudioJob;
        if (resp.job_id) {
          setJobs({ [resp.job_id]: resp });
          setRunIds([resp.job_id]);
        }
        pushToast({ type: "success", title: "工作流包任务已提交", description: pack.label });
        return;
      }
      if (!mode) return;
      const problem = validateSubmission(mode, form, submitContext);
      if (problem) {
        fail(problem);
        return;
      }
      const fd = await buildBuiltinFormData(mode, form, submitContext, fail);
      if (!fd) return;
      if (mode.id === "convert") {
        const resp = (await studioApi.submitJob("/api/convert", fd)) as unknown as { files?: MediaItem[] };
        setJobs({});
        setRunIds([]);
        setDirectResults(
          (resp.files ?? []).map((f) => ({
            ...f,
            preview_url: f.url ?? gwFileUrl(f.rel),
            thumb_url: f.url ?? gwFileUrl(f.rel),
          })),
        );
        pushToast({ type: "success", title: "转换完成", description: `共 ${resp.files?.length ?? 0} 个文件` });
        refreshHistory();
        return;
      }
      const resp = (await studioApi.submitJob(mode.endpoint, fd)) as unknown as StudioJob & { job_ids?: string[] };
      if (resp.job_id) setJobs({ [resp.job_id]: resp });
      if (Array.isArray(resp.job_ids) && resp.job_ids.length > 0) setRunIds(resp.job_ids);
      else if (resp.job_id) setRunIds([resp.job_id]);
      pushToast({ type: "success", title: "任务已提交", description: mode.label });
    } catch (err) {
      pushToast({ type: "error", title: "提交失败", description: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  }, [submitting, activeJob, waitingForPack, pack, variant, form, packFiles, primaryInput, brushMask, source, sourceVideo, mode, submitContext, fail, pushToast, refreshHistory]);

  const optimizePrompt = useCallback(async () => {
    const prompt = (form.prompt ?? "").trim();
    if (!prompt || optimizing) return;
    if (!source) {
      pushToast({ type: "error", title: "提示词优化需要参考图", description: "请先上传一张图片" });
      return;
    }
    setOptimizing(true);
    try {
      const fd = new FormData();
      fd.append("prompt", prompt);
      fd.append("mode", mode?.id ?? modeId);
      if (source.file) fd.append("image", source.file);
      else if (source.rel) fd.append("image_refs", JSON.stringify([{ rel: source.rel }]));
      const resp = (await studioApi.optimizePrompt(fd)) as unknown as { optimized_prompt?: string };
      if (resp.optimized_prompt) {
        setField("prompt", resp.optimized_prompt);
        pushToast({ type: "success", title: "提示词已优化" });
      }
    } catch (err) {
      pushToast({ type: "error", title: "优化失败", description: (err as Error).message });
    } finally {
      setOptimizing(false);
    }
  }, [form.prompt, optimizing, source, mode, modeId, pushToast, setField]);

  /** 把历史/结果图加载为当前模式的输入素材。 */
  const loadAsSource = useCallback(
    (item: { rel?: string; url?: string; preview_url?: string; filename?: string }) => {
      setSource({
        rel: item.rel ?? null,
        file: null,
        url: item.rel ? studioApi.fileUrl(item.rel) : gwFileUrl(item.preview_url ?? item.url),
        name: item.filename ?? "图片",
      });
      setSourceVideo(null);
      setRunIds([]);
      setJobs({});
      setDirectResults([]);
    },
    [],
  );

  /** 流水线 transfer：把结果/历史图作为输入切到目标工坊模式。 */
  const sendToMode = useCallback(
    (item: { rel?: string; url?: string; preview_url?: string; filename?: string }, target: "edit" | "upscale" | "remove") => {
      onModeTarget(target);
      setModeId(target);
      applyModeDefaults(target);
      loadAsSource(item);
    },
    [applyModeDefaults, onModeTarget, loadAsSource],
  );

  const resetResults = useCallback(() => {
    setDirectResults([]);
    setRunIds([]);
    setJobs({});
  }, []);

  const clearCanvas = useCallback(() => {
    setSource(null);
    setSourceVideo(null);
    setRefImage(null);
    setConvertFiles([]);
    setPackFiles({});
    resetResults();
    maskRef.current?.clear();
  }, [resetResults]);

  const canSubmit = useMemo(() => {
    if (submitting || activeJob || waitingForPack) return false;
    if (pack) {
      return !primaryInput?.required || (primaryInput.type === "image" ? Boolean(source) : Boolean(sourceVideo));
    }
    if (!mode) return false;
    return validateSubmission(mode, form, submitContext) === null;
  }, [submitting, activeJob, waitingForPack, pack, primaryInput, source, sourceVideo, mode, form, submitContext]);

  return {
    modeId, variant, onVariantChange, form, setField, onModeChange,
    source, setSource, sourceVideo, setSourceVideo, refImage, setRefImage,
    convertFiles, setConvertFiles, packFiles, setPackFiles, maskRef,
    mode, pack, primaryInput, brushMask, needsImage, needsVideo, needsMask, activeJob, results: shownResults, jobError,
    submitting, optimizing, submit, optimizePrompt, sendToMode, loadAsSource, resetResults, clearCanvas, canSubmit,
  };
}
