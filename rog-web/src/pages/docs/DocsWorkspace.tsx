import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { mineruApi } from "@/lib/api";
import { cn, formatBytes, formatDurationMs, formatRelativeTime } from "@/lib/format";
import { renderMarkdown } from "@/lib/markdown";
import { usePlatformStore } from "@/stores/platform";

const PdfViewer = lazy(() => import("./PdfViewer"));

interface UnifiedFile {
  file_id: string;
  filename: string;
  rel_path?: string;
  size_bytes: number;
  status: string;
  elapsed_ms?: number;
  pages?: number;
  error?: string;
}

interface UnifiedJob {
  id: string;
  name: string;
  status: string;
  created_at: number;
  counts: {
    total: number;
    uploaded?: number;
    queued: number;
    running: number;
    done: number;
    failed: number;
    canceled: number;
  };
  files: UnifiedFile[];
}

interface SelectedPreview {
  jobId: string;
  fileId: string;
  filename: string;
  status: string;
  mode: "source" | "markdown";
}

const ACCEPTED_EXTS = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"];

function statusBadge(raw: string): { label: string; cls: string } {
  switch (raw) {
    case "uploaded":
      return { label: "待解析", cls: "bg-surface-sunken text-muted-foreground border-border" };
    case "running":
      return { label: "解析中", cls: "bg-primary/10 text-primary border-primary/20" };
    case "done":
      return { label: "已完成", cls: "bg-success/10 text-success-fg border-success/20" };
    case "paused":
      return { label: "已暂停", cls: "bg-warning/10 text-warning-fg border-warning/20" };
    case "failed":
    case "error":
    case "partial_failed":
      return { label: "失败", cls: "bg-destructive/10 text-destructive-fg border-destructive/20" };
    case "canceled":
    case "cancelled":
      return { label: "已取消", cls: "bg-muted text-muted-foreground border-border" };
    default:
      return { label: "排队中", cls: "bg-info/10 text-info-fg border-info/20" };
  }
}

export function DocsWorkspace({ filter }: { filter: "all" | "active" }) {
  const pushToast = usePlatformStore((s) => s.pushToast);

  const [jobs, setJobs] = useState<UnifiedJob[]>([]);
  const [allowedDirs, setAllowedDirs] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [serverDirMode, setServerDirMode] = useState(false);
  const [dirPath, setDirPath] = useState("");
  const [recursive, setRecursive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [parsingAll, setParsingAll] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [selected, setSelected] = useState<SelectedPreview | null>(null);
  const [mdView, setMdView] = useState<"render" | "source">("render");
  const [mdText, setMdText] = useState("");
  const [mdLoading, setMdLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const loadJobs = useCallback(async () => {
    try {
      const data = (await mineruApi.listBatchJobs()) as unknown as {
        jobs?: UnifiedJob[];
        allowed_dirs?: string[];
      };
      setJobs(data.jobs ?? []);
      if (data.allowed_dirs) setAllowedDirs(data.allowed_dirs);
    } catch {
      // 保留当前列表
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const hasActive = useMemo(
    () => jobs.some((j) => j.status === "running" || j.status === "queued"),
    [jobs],
  );

  const pendingUploadCount = useMemo(
    () => jobs.reduce((sum, j) => sum + j.files.filter((f) => f.status === "uploaded").length, 0),
    [jobs],
  );

  useEffect(() => {
    const iv = window.setInterval(() => void loadJobs(), hasActive ? 2200 : 9000);
    return () => window.clearInterval(iv);
  }, [hasActive, loadJobs]);

  // 同步当前选中文件的最新状态
  useEffect(() => {
    if (!selected) return;
    const job = jobs.find((j) => j.id === selected.jobId);
    const file = job?.files.find((f) => f.file_id === selected.fileId);
    if (file && file.status !== selected.status) {
      setSelected((prev) => (prev ? { ...prev, status: file.status } : prev));
    }
  }, [jobs, selected]);

  // 当选中 Markdown 模式且文件已完成时拉取 Markdown
  useEffect(() => {
    if (!selected || selected.mode !== "markdown") return;
    if (selected.status !== "done") {
      setMdText("");
      return;
    }
    let cancelled = false;
    setMdLoading(true);
    mineruApi
      .getBatchFileMarkdown(selected.jobId, selected.fileId)
      .then((res) => {
        if (!cancelled) setMdText(res.markdown ?? "");
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setMdText("");
          pushToast({ type: "error", title: "加载解析结果失败", description: err.message });
        }
      })
      .finally(() => {
        if (!cancelled) setMdLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected?.jobId, selected?.fileId, selected?.mode, selected?.status, pushToast]);

  const uploadFilesToList = useCallback(
    async (incoming: FileList | File[]) => {
      const valid = Array.from(incoming).filter((f) =>
        ACCEPTED_EXTS.some((ext) => f.name.toLowerCase().endsWith(ext)),
      );
      if (valid.length === 0) {
        pushToast({ type: "warning", title: "不支持的文件格式", description: `支持 ${ACCEPTED_EXTS.join(" / ")}` });
        return;
      }
      setUploading(true);
      try {
        const form = new FormData();
        for (const f of valid) form.append("files", f);
        form.append("auto_start", "false");
        await mineruApi.createBatchJob(form);
        await loadJobs();
        pushToast({ type: "success", title: `已上传 ${valid.length} 个文件到列表` });
      } catch (err) {
        pushToast({ type: "error", title: "上传失败", description: (err as Error).message });
      } finally {
        setUploading(false);
      }
    },
    [loadJobs, pushToast],
  );

  const submitServerDir = async () => {
    if (!dirPath.trim() || uploading) return;
    setUploading(true);
    try {
      await mineruApi.createBatchFromDir({
        name: "",
        dir_path: dirPath.trim(),
        recursive,
        formula: true,
        table: true,
        keep_images: true,
      });
      setDirPath("");
      await loadJobs();
      pushToast({ type: "success", title: "已导入目录文件到解析队列" });
    } catch (err) {
      pushToast({ type: "error", title: "导入目录失败", description: (err as Error).message });
    } finally {
      setUploading(false);
    }
  };

  const parseAllPending = async () => {
    if (parsingAll || pendingUploadCount === 0) return;
    setParsingAll(true);
    try {
      const res = await mineruApi.parseAllPending();
      await loadJobs();
      pushToast({ type: "success", title: `已提交 ${res.enqueued} 个文件开始解析` });
    } catch (err) {
      pushToast({ type: "error", title: "一键解析失败", description: (err as Error).message });
    } finally {
      setParsingAll(false);
    }
  };

  const parseSingleFile = async (jobId: string, fileId: string) => {
    try {
      await mineruApi.parseBatchFile(jobId, fileId);
      await loadJobs();
    } catch (err) {
      pushToast({ type: "error", title: "启动解析失败", description: (err as Error).message });
    }
  };

  const deleteSingleFile = async (jobId: string, fileId: string) => {
    try {
      await mineruApi.deleteBatchFile(jobId, fileId);
      if (selected?.jobId === jobId && selected?.fileId === fileId) {
        setSelected(null);
      }
      await loadJobs();
    } catch (err) {
      pushToast({ type: "error", title: "删除失败", description: (err as Error).message });
    }
  };

  const runJobAction = async (jobId: string, action: "pause" | "resume" | "cancel" | "retry-failed") => {
    try {
      await mineruApi.batchAction(jobId, action);
      await loadJobs();
    } catch (err) {
      pushToast({ type: "error", title: "操作失败", description: (err as Error).message });
    }
  };

  const deleteJob = async (jobId: string) => {
    try {
      await mineruApi.deleteBatchJob(jobId);
      if (selected?.jobId === jobId) setSelected(null);
      await loadJobs();
    } catch (err) {
      pushToast({ type: "error", title: "删除失败", description: (err as Error).message });
    }
  };

  const copyMarkdown = async () => {
    if (!mdText) return;
    try {
      await navigator.clipboard.writeText(mdText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      pushToast({ type: "error", title: "复制失败" });
    }
  };

  const shownJobs = useMemo(
    () => (filter === "active" ? jobs.filter((j) => j.status === "running" || j.status === "queued" || j.status === "paused") : jobs),
    [jobs, filter],
  );

  const renderedHtml = useMemo(
    () =>
      selected?.mode === "markdown" && mdText
        ? renderMarkdown(mdText, mineruApi.batchFileAssetUrl(selected.jobId, selected.fileId))
        : "",
    [selected, mdText],
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      {/* 左侧：上传区 + 统一文件列表 */}
      <div className="w-full lg:w-[430px] shrink-0 border-b lg:border-b-0 lg:border-r border-border bg-card/40 flex flex-col min-h-0">
        <div className="p-3.5 border-b border-border space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">上传文档</span>
            <button
              type="button"
              onClick={() => setServerDirMode((v) => !v)}
              className="text-[11px] text-link hover:underline cursor-pointer"
            >
              {serverDirMode ? "切换为文件上传" : "服务器目录"}
            </button>
          </div>

          {serverDirMode ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  value={dirPath}
                  onChange={(e) => setDirPath(e.target.value)}
                  placeholder={allowedDirs[0] ?? "/path/to/pdfs"}
                  className="flex-1 h-8 rounded-lg border border-border bg-card px-2.5 text-xs outline-none focus:border-ring"
                />
                <button
                  type="button"
                  disabled={uploading || !dirPath.trim()}
                  onClick={() => void submitServerDir()}
                  className="h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary-hover disabled:opacity-50 cursor-pointer shrink-0"
                >
                  导入
                </button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                <input type="checkbox" checked={recursive} onChange={(e) => setRecursive(e.target.checked)} className="h-3.5 w-3.5 accent-primary" />
                递归扫描子目录
              </label>
            </div>
          ) : (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) void uploadFilesToList(e.dataTransfer.files); }}
              onClick={() => !uploading && fileInputRef.current?.click()}
              className={cn(
                "rounded-xl border border-dashed p-3.5 text-center cursor-pointer transition-colors",
                dragging ? "border-primary bg-primary/10" : "border-border-strong bg-surface-sunken/70 hover:border-primary/60",
                uploading && "opacity-60 pointer-events-none",
              )}
            >
              {uploading ? (
                <div className="flex items-center justify-center gap-2 py-1 text-xs text-primary font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在上传到列表…
                </div>
              ) : (
                <>
                  <Upload className="h-4 w-4 mx-auto text-muted-foreground mb-1" />
                  <div className="text-xs font-medium">点击或拖入文件直接上传到列表</div>
                  <div className="mt-1 flex items-center justify-center gap-3 text-[11px] text-subtle-foreground">
                    <span>支持 PDF、PNG、JPG（可多选）</span>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); folderInputRef.current?.click(); }}
                      className="inline-flex items-center gap-1 text-link hover:underline cursor-pointer"
                    >
                      <FolderOpen className="h-3 w-3" /> 选择文件夹
                    </button>
                  </div>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_EXTS.join(",")}
                className="hidden"
                onChange={(e) => { if (e.target.files?.length) void uploadFilesToList(e.target.files); e.target.value = ""; }}
              />
              <input
                ref={(el) => {
                  folderInputRef.current = el;
                  if (el) el.setAttribute("webkitdirectory", "");
                }}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => { if (e.target.files?.length) void uploadFilesToList(e.target.files); e.target.value = ""; }}
              />
            </div>
          )}
        </div>

        {/* 文档列表标题栏 + 一键解析按钮 */}
        <div className="px-3.5 py-2 border-b border-border flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-muted-foreground">
            文档列表 ({shownJobs.length})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={parsingAll || pendingUploadCount === 0}
              onClick={() => void parseAllPending()}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-primary-hover transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              title="将所有待解析文件加入后台队列"
            >
              {parsingAll ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              一键解析{pendingUploadCount > 0 ? ` (${pendingUploadCount})` : ""}
            </button>
            <button
              type="button"
              onClick={() => void loadJobs()}
              className="p-1.5 rounded-md text-subtle-foreground hover:text-foreground hover:bg-accent cursor-pointer"
              title="刷新列表"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2.5">
          {shownJobs.length === 0 ? (
            <div className="text-center py-10 text-xs text-subtle-foreground">
              {loading ? "正在加载…" : "暂无文件，拖入或选择后将立刻出现在这里"}
            </div>
          ) : (
            shownJobs.map((job) => {
              const jobBadge = statusBadge(job.status);
              const total = job.counts?.total ?? job.files.length;
              const done = job.counts?.done ?? 0;
              return (
                <div key={job.id} className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="px-3 py-2 border-b border-border/70 bg-surface-sunken/50 flex items-center gap-2">
                    <span className={cn("px-1.5 py-0.5 rounded border text-[10px] font-medium shrink-0", jobBadge.cls)}>
                      {jobBadge.label}
                    </span>
                    <span className="text-xs font-medium truncate flex-1" title={job.name}>
                      {job.name}
                    </span>
                    <span className="text-[10px] text-subtle-foreground tabular-nums shrink-0">
                      {done}/{total} · {formatRelativeTime(job.created_at * 1000)}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {(job.status === "running" || job.status === "queued") && (
                        <button type="button" onClick={() => void runJobAction(job.id, "pause")} className="p-1 rounded hover:bg-accent text-muted-foreground cursor-pointer" title="暂停批次">
                          <Pause className="h-3 w-3" />
                        </button>
                      )}
                      {job.status === "paused" && (
                        <button type="button" onClick={() => void runJobAction(job.id, "resume")} className="p-1 rounded hover:bg-accent text-primary cursor-pointer" title="继续批次">
                          <Play className="h-3 w-3" />
                        </button>
                      )}
                      {(job.counts?.failed ?? 0) > 0 && (
                        <button type="button" onClick={() => void runJobAction(job.id, "retry-failed")} className="p-1 rounded hover:bg-accent text-warning-fg cursor-pointer" title="重试失败">
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                      {done > 0 && (
                        <a href={mineruApi.batchDownloadUrl(job.id)} className="p-1 rounded hover:bg-accent text-muted-foreground" title="下载结果 ZIP">
                          <Download className="h-3 w-3" />
                        </a>
                      )}
                      {job.files.length > 1 && (
                        <button type="button" onClick={() => void deleteJob(job.id)} className="p-1 rounded hover:bg-destructive/10 text-subtle-foreground hover:text-destructive-fg cursor-pointer" title="删除整批">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-border/50">
                    {job.files.map((f) => {
                      const fb = statusBadge(f.status);
                      const isSel = selected?.jobId === job.id && selected?.fileId === f.file_id;
                      const canParse = f.status === "uploaded" || f.status === "failed" || f.status === "canceled";
                      return (
                        <div
                          key={f.file_id}
                          className={cn(
                            "px-3 py-2 flex items-center gap-2 text-xs transition-colors",
                            isSel ? "bg-primary/6" : "hover:bg-accent/40",
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-foreground" title={f.rel_path || f.filename}>
                              {f.filename}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-[10px] text-subtle-foreground tabular-nums">
                              <span className={cn("px-1 py-px rounded border text-[10px]", fb.cls)}>{fb.label}</span>
                              <span>{formatBytes(f.size_bytes)}</span>
                              {f.elapsed_ms ? <span>{formatDurationMs(f.elapsed_ms)}</span> : null}
                              {f.pages ? <span>{f.pages} 页</span> : null}
                            </div>
                            {f.error && <div className="mt-0.5 text-[10px] text-destructive-fg truncate" title={f.error}>{f.error}</div>}
                          </div>

                          {/* 文件行操作：预览 / 解析(或结果) / 删除 */}
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setSelected({
                                  jobId: job.id,
                                  fileId: f.file_id,
                                  filename: f.filename,
                                  status: f.status,
                                  mode: "source",
                                })
                              }
                              className={cn(
                                "inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer",
                                isSel && selected?.mode === "source"
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-surface-sunken text-muted-foreground hover:text-foreground",
                              )}
                              title="用 pdf.js 预览原文件"
                            >
                              <Eye className="h-3 w-3" />
                              预览
                            </button>

                            {f.status === "done" ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setSelected({
                                    jobId: job.id,
                                    fileId: f.file_id,
                                    filename: f.filename,
                                    status: f.status,
                                    mode: "markdown",
                                  })
                                }
                                className={cn(
                                  "inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer",
                                  isSel && selected?.mode === "markdown"
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border bg-surface-sunken text-muted-foreground hover:text-foreground",
                                )}
                                title="查看解析结果"
                              >
                                <FileCode2 className="h-3 w-3" />
                                结果
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!canParse}
                                onClick={() => void parseSingleFile(job.id, f.file_id)}
                                className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-border bg-surface-sunken text-[11px] font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                                title={canParse ? "开始解析此文件" : "解析中或排队中"}
                              >
                                {f.status === "running" ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Play className="h-3 w-3" />
                                )}
                                解析
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={f.status === "running"}
                              onClick={() => void deleteSingleFile(job.id, f.file_id)}
                              className="inline-flex items-center justify-center h-6 w-6 rounded-md border border-border bg-surface-sunken text-subtle-foreground hover:text-destructive-fg hover:border-destructive/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              title="删除文件"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 右侧：按需加载的 pdf.js 原件预览 / Markdown 解析结果预览 */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-card">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12">
            <div className="h-12 w-12 rounded-2xl bg-surface-sunken border border-border flex items-center justify-center">
              <FileText className="h-5 w-5 text-subtle-foreground" />
            </div>
            <div className="mt-3 text-sm font-semibold">选择或上传文档</div>
            <p className="mt-1 text-xs text-muted-foreground max-w-sm">
              点击文件行中的「预览」按需用 pdf.js 查看原件，或点击「解析」开始转换。
            </p>
          </div>
        ) : (
          <>
            <div className="shrink-0 h-11 border-b border-border px-4 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold truncate">{selected.filename}</span>
              <div className="flex items-center gap-2 shrink-0">
                <div className="inline-flex rounded-lg border border-border bg-surface-sunken p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelected((s) => (s ? { ...s, mode: "source" } : s))}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors",
                      selected.mode === "source" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    原文件 (pdf.js)
                  </button>
                  <button
                    type="button"
                    disabled={selected.status !== "done"}
                    onClick={() => setSelected((s) => (s ? { ...s, mode: "markdown" } : s))}
                    className={cn(
                      "px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors disabled:opacity-40",
                      selected.mode === "markdown" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    解析结果
                  </button>
                </div>

                {selected.mode === "markdown" && selected.status === "done" && (
                  <>
                    <div className="inline-flex rounded-lg border border-border bg-surface-sunken p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setMdView("render")}
                        className={cn("px-2 py-1 rounded-md cursor-pointer", mdView === "render" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground")}
                      >
                        渲染
                      </button>
                      <button
                        type="button"
                        onClick={() => setMdView("source")}
                        className={cn("px-2 py-1 rounded-md cursor-pointer", mdView === "source" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground")}
                      >
                        源码
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyMarkdown()}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-border text-[11px] hover:bg-accent cursor-pointer"
                    >
                      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
                      {copied ? "已复制" : "复制"}
                    </button>
                  </>
                )}
              </div>
            </div>

            {selected.mode === "source" ? (
              <Suspense
                fallback={
                  <div className="flex-1 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" /> 正在按需加载 pdf.js…
                  </div>
                }
              >
                <PdfViewer
                  url={mineruApi.batchFileSourceUrl(selected.jobId, selected.fileId)}
                  filename={selected.filename}
                />
              </Suspense>
            ) : mdLoading ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" /> 正在加载解析结果…
              </div>
            ) : mdView === "render" ? (
              <div className="flex-1 min-h-0 overflow-y-auto">
                <article className="rog-prose max-w-4xl mx-auto px-6 py-6" dangerouslySetInnerHTML={{ __html: renderedHtml }} />
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-auto bg-surface-sunken">
                <pre className="p-5 text-xs leading-relaxed font-mono text-muted-foreground whitespace-pre-wrap break-words">
                  {mdText}
                </pre>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
