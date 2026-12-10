import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Loader2, Mic, Square, Trash2, UploadCloud, Waves } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { cn, formatRelativeTime } from "@/lib/format";
import { detectModels, setComposerDraft } from "./chatStore";

const ASR_FALLBACK = ["whisper", "whisper-gpu", "whisper-cpu"];
const AUDIO_EXTS = ["mp3", "wav", "m4a", "webm", "ogg", "flac"];
const LANGUAGES = [
  { value: "", label: "自动检测" },
  { value: "zh", label: "中文" },
  { value: "en", label: "英文" },
  { value: "ja", label: "日文" },
  { value: "ko", label: "韩文" },
  { value: "fr", label: "法文" },
  { value: "de", label: "德文" },
];

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function AsrView() {
  const navigate = useNavigate();
  const models = usePlatformStore((s) => s.models);
  const pushToast = usePlatformStore((s) => s.pushToast);

  const asrModelIds = useMemo(() => detectModels(models, "audio_transcriptions", /whisper/i, ASR_FALLBACK), [models]);
  const [model, setModel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [language, setLanguage] = useState("");
  const [prompt, setPrompt] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [resultAt, setResultAt] = useState<number | null>(null);

  const recRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; timer: number } | null>(null);
  const effectiveModel = asrModelIds.includes(model) ? model : asrModelIds[0] ?? "";

  useEffect(() => {
    if (!model && asrModelIds.length > 0) setModel(asrModelIds[0]);
  }, [asrModelIds, model]);

  useEffect(() => () => {
    const rec = recRef.current;
    if (rec) {
      window.clearInterval(rec.timer);
      rec.stream.getTracks().forEach((t) => t.stop());
      if (rec.recorder.state !== "inactive") rec.recorder.stop();
    }
  }, []);

  const acceptFile = (f: File | undefined | null) => {
    if (!f) return;
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    if (!AUDIO_EXTS.includes(ext) && !f.type.startsWith("audio/")) {
      setError(`不支持的音频格式 .${ext || f.type}，支持 ${AUDIO_EXTS.join(" / ")}`);
      return;
    }
    setError("");
    setFile(f);
  };

  const startRecording = async () => {
    if (recording) return;
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        setFile(new File([blob], `recording-${Date.now()}.webm`, { type: blob.type }));
        stream.getTracks().forEach((t) => t.stop());
        window.clearInterval(timer);
        setRecording(false);
        setRecordSec(0);
        recRef.current = null;
      };
      const timer = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
      recRef.current = { recorder, stream, timer };
      recorder.start();
      setRecording(true);
      setRecordSec(0);
    } catch (err) {
      setError(`无法访问麦克风：${(err as Error).message}`);
    }
  };

  const stopRecording = () => {
    const rec = recRef.current;
    if (rec && rec.recorder.state !== "inactive") rec.recorder.stop();
  };

  const transcribe = async () => {
    if (!file || transcribing || !effectiveModel) return;
    setTranscribing(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("model", effectiveModel);
      if (language) form.append("language", language);
      if (prompt.trim()) form.append("prompt", prompt.trim());
      const res = await fetch("/v1/audio/transcriptions", { method: "POST", body: form });
      if (!res.ok) {
        let msg = `转写失败 (HTTP ${res.status})`;
        try {
          const data = await res.json();
          msg = data?.error?.message ?? data?.error ?? msg;
        } catch {}
        throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
      }
      const data = await res.json();
      const text = typeof data?.text === "string" ? data.text : JSON.stringify(data);
      setResult(text);
      setResultAt(Date.now());
      pushToast({ type: "success", title: "语音转写完成", description: effectiveModel });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTranscribing(false);
    }
  };

  const charCount = [...result.replace(/\s/g, "")].length;
  const wordCount = (result.match(/[a-zA-Z0-9'’-]+/g)?.length ?? 0) + (result.match(/[\u4e00-\u9fff\u3040-\u30ff]/g)?.length ?? 0);

  const selectCls = "h-9 px-2 rounded-lg border border-border bg-card text-xs text-foreground focus:outline-none focus:border-ring";

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-4">
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs text-muted-foreground">
              <span className="block mb-1.5">ASR 模型（自动检测）</span>
              <select value={effectiveModel} onChange={(e) => setModel(e.target.value)} className={cn(selectCls, "w-full font-mono")}>
                {asrModelIds.map((id) => <option key={id} value={id}>{id}</option>)}
              </select>
            </label>
            <label className="block text-xs text-muted-foreground">
              <span className="block mb-1.5">语言</span>
              <select value={language} onChange={(e) => setLanguage(e.target.value)} className={cn(selectCls, "w-full")}>
                {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </label>
            <label className="block text-xs text-muted-foreground">
              <span className="block mb-1.5">提示词（可选，引导术语）</span>
              <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="例如：专有名词、行业术语" className={cn(selectCls, "w-full")} />
            </label>
          </div>

          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); acceptFile(e.dataTransfer.files?.[0]); }}
            className={cn(
              "rounded-xl border-2 border-dashed p-6 text-center transition-colors",
              dragOver ? "border-primary bg-primary/5" : "border-border-strong",
            )}
          >
            {file ? (
              <div className="flex items-center justify-center gap-3">
                <Waves className="h-5 w-5 text-primary shrink-0" />
                <span className="min-w-0 truncate text-sm text-foreground">{file.name}</span>
                <span className="text-[11px] text-subtle-foreground shrink-0">{(file.size / 1024).toFixed(0)} KiB</span>
                <button onClick={() => setFile(null)} aria-label="移除文件" className="p-1 rounded hover:bg-muted text-muted-foreground"><Trash2 className="h-4 w-4" /></button>
              </div>
            ) : (
              <>
                <UploadCloud className="h-6 w-6 mx-auto text-subtle-foreground mb-2" />
                <p className="text-xs text-muted-foreground">
                  拖拽音频到此处，或
                  <label className="text-primary cursor-pointer hover:underline ml-1">
                    选择文件
                    <input type="file" accept={AUDIO_EXTS.map((e) => `.${e}`).join(",")} className="hidden" onChange={(e) => { acceptFile(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                </p>
                <p className="text-[10px] text-subtle-foreground mt-1">支持 {AUDIO_EXTS.join(" / ")}</p>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {recording ? (
              <button onClick={stopRecording} className="inline-flex items-center gap-2 h-9 px-4 rounded-lg border border-destructive/40 text-destructive-fg text-xs font-medium hover:bg-destructive/10 transition-colors">
                <Square className="h-3.5 w-3.5 fill-current" /> 停止录音
                <span className="font-mono tabular-nums">{formatSeconds(recordSec)}</span>
                <span className="h-2 w-2 rounded-full bg-destructive animate-pulse" />
              </button>
            ) : (
              <button onClick={() => void startRecording()} className="inline-flex items-center gap-2 h-9 px-4 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:border-border-strong transition-colors">
                <Mic className="h-4 w-4" /> 麦克风录音
              </button>
            )}
            <button
              onClick={() => void transcribe()}
              disabled={!file || transcribing || !effectiveModel}
              className="ml-auto inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary-hover disabled:opacity-40 transition-colors"
            >
              {transcribing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Waves className="h-4 w-4" />}
              {transcribing ? "转写中…" : "开始转写"}
            </button>
          </div>
          {error && <p className="text-xs text-destructive-fg">{error}</p>}
        </section>

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">转写结果</h2>
            {resultAt && <span className="text-[10px] text-subtle-foreground">{formatRelativeTime(resultAt)}</span>}
            <span className="ml-auto text-[11px] text-subtle-foreground tabular-nums">{charCount} 字 · {wordCount} 词</span>
          </div>
          <textarea
            value={result}
            onChange={(e) => setResult(e.target.value)}
            rows={7}
            placeholder="转写文本将显示在这里，可直接编辑修正。"
            className="w-full resize-y rounded-lg border border-border bg-background p-3 text-[13px] leading-relaxed text-foreground placeholder:text-placeholder focus:outline-none focus:border-ring"
          />
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                if (!result) return;
                void navigator.clipboard.writeText(result).then(
                  () => pushToast({ type: "success", title: "全文已复制" }),
                  () => pushToast({ type: "error", title: "复制失败" }),
                );
              }}
              disabled={!result}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border text-xs text-muted-foreground hover:text-foreground hover:border-border-strong disabled:opacity-40 transition-colors"
            >
              <Copy className="h-3.5 w-3.5" /> 复制全文
            </button>
            <button
              onClick={() => {
                if (!result) return;
                setComposerDraft(result);
                window.dispatchEvent(new CustomEvent("rog-chat-draft"));
                navigate("/chat?tab=chat");
                pushToast({ type: "info", title: "已发送到对话输入框" });
              }}
              disabled={!result}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 disabled:opacity-40 transition-colors"
            >
              发送到对话
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}