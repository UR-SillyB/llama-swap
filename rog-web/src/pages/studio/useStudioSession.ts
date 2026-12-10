import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { studioApi } from "@/lib/api";
import type { MaskCanvasHandle } from "./MaskCanvas";
import type { BuiltinMode, MediaItem, StudioJob, WorkflowPack } from "./studioTypes";
import {
  BUILTIN_MODES, gwFileUrl, isPackMode, packDefaultForm, packIdOf,
} from "./studioTypes";
import {
  buildBuiltinFormData,
  buildPackFormData,
  validateSubmission,
  type SubmitContext,
} from "./studioSubmit";

export type ToastFn = (toast: { type: "info" | "success" | "error"; title: string; description?: string }) => void;

/** Studio 会话状态：表单、素材、作业轮询与提交逻辑。 */
export function useStudioSession(opts: {
  packs: WorkflowPack[];
  pushToast: ToastFn;
  refreshHistory: () => void;
  onModeTarget: (target: "edit" | "upscale" | "remove") => void;
}) {
  const { packs, pushToast, refreshHistory, onModeTarget } = opts;

  const [modeId, setModeId] = useState("t2i");
  const [variant, setVariant] = useState("default");
  const [form, setForm] = useState<Record<string, string>>({ ...BUILTIN_MODES.t2i.defaults });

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

  const pack = isPackMode(modeId) ? packs.find((p) => p.id === packIdOf(modeId)) ?? null : null;
  const mode: BuiltinMode | null = pack ? null : BUILTIN_MODES[modeId as keyof typeof BUILTIN_MODES] ?? null;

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
    (nextModeId: string, nextVariant = "default") => {
      const p = isPackMode(nextModeId) ? packs.find((x) => x.id === packIdOf(nextModeId)) : null;
      if (p) {
        setVariant(nextVariant);
        setForm(packDefaultForm(p, nextVariant));
      } else {
        const m = BUILTIN_MODES[nextModeId as keyof typeof BUILTIN_MODES];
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

  // 作业轮询
  useEffect(() => {
    if (runIds.length === 0) return;
    const pending = runIds.filter(
      (id) => !jobs[id] || (jobs[id].status !== "completed" && jobs[id].status !== "error"),
    );
    if (pending.length === 0) return;
    let cancelled = false;
    const tick = async () => {
      const snaps = await Promise.allSettled(pending.map((id) => studioApi.getJob(id)));
      if (cancelled) return;
      setJobs((prev) => {
        const next = { ...prev };
        snaps.forEach((s, i) => {
          if (s.status === "fulfilled") next[pending[i]] = s.value as unknown as StudioJob;
        });
        return next;
      });
    };
    void tick();
    const t = window.setInterval(() => void tick(), 1600);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [runIds, jobs]);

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
    if (submitting || activeJob) return;
    setSubmitting(true);
    try {
      if (pack) {
        const fd = buildPackFormData(pack, variant, form, packFiles, fail);
        if (!fd) return;
        const resp = (await studioApi.submitJob(`/api/jobs/pack/${encodeURIComponent(pack.id)}`, fd)) as unknown as StudioJob;
        if (resp.job_id) setRunIds([resp.job_id]);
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
      if (Array.isArray(resp.job_ids) && resp.job_ids.length > 0) setRunIds(resp.job_ids);
      else if (resp.job_id) setRunIds([resp.job_id]);
      pushToast({ type: "success", title: "任务已提交", description: mode.label });
    } catch (err) {
      pushToast({ type: "error", title: "提交失败", description: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  }, [submitting, activeJob, pack, variant, form, packFiles, mode, submitContext, fail, pushToast, refreshHistory]);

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
      fd.append("mode", modeId);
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
  }, [form.prompt, optimizing, source, modeId, pushToast, setField]);

  /** 把历史/结果图加载为当前模式的输入素材。 */
  const loadAsSource = useCallback(
    (item: { rel?: string; url?: string; preview_url?: string; filename?: string }) => {
      setSource({
        rel: item.rel ?? null,
        file: null,
        url: gwFileUrl(item.preview_url ?? item.url ?? item.rel),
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

  const clearCanvas = useCallback(() => {
    setSource(null);
    setSourceVideo(null);
    setRefImage(null);
    setConvertFiles([]);
    setDirectResults([]);
    setRunIds([]);
    setJobs({});
    maskRef.current?.clear();
  }, []);

  const canSubmit = useMemo(() => {
    if (submitting || activeJob) return false;
    if (pack) return true;
    if (!mode) return false;
    return validateSubmission(mode, form, submitContext) === null;
  }, [submitting, activeJob, pack, mode, form, submitContext]);

  return {
    modeId, setModeId, variant, setVariant, form, setField, applyModeDefaults, onModeChange,
    source, setSource, sourceVideo, setSourceVideo, refImage, setRefImage,
    convertFiles, setConvertFiles, packFiles, setPackFiles, maskRef,
    mode, pack, activeJob, results: shownResults, jobError,
    submitting, optimizing, submit, optimizePrompt, sendToMode, loadAsSource, clearCanvas, canSubmit,
  };
}