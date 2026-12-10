import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, Trash2, Volume2, Waves, X } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { cn, formatRelativeTime } from "@/lib/format";
import { detectModels, newId } from "./chatStore";

const KOKORO_VOICES = ["zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang"];
const TTS_FALLBACK = ["kokoro-tts", "indextts-clone"];
const CUSTOM_VOICE = "__custom__";

interface Clip {
  id: string;
  url: string;
  name: string;
  model: string;
  size: number;
  at: number;
}

function clipName(model: string): string {
  const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
  return `${model.replace(/[^\w.-]+/g, "_")}-${stamp}.wav`;
}

export function TtsView() {
  const models = usePlatformStore((s) => s.models);
  const pushToast = usePlatformStore((s) => s.pushToast);

  const ttsModelIds = useMemo(() => detectModels(models, "audio_speech", /tts|kokoro|indextts/i, TTS_FALLBACK), [models]);
  const [model, setModel] = useState("");
  const [text, setText] = useState("");
  const [voice, setVoice] = useState(KOKORO_VOICES[0]);
  const [customVoice, setCustomVoice] = useState("");
  const [speed, setSpeed] = useState(1.0);
  const [refAudio, setRefAudio] = useState<{ name: string; size: number; dataUrl: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [clips, setClips] = useState<Clip[]>([]);

  const effectiveModel = ttsModelIds.includes(model) ? model : ttsModelIds[0] ?? "";
  const isIndexTts = /indextts/i.test(effectiveModel);
  const isKokoro = !isIndexTts;

  useEffect(() => {
    if (!model && ttsModelIds.length > 0) setModel(ttsModelIds[0]);
  }, [ttsModelIds, model]);

  const clipsRef = useRef<Clip[]>([]);
  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);
  useEffect(() => () => clipsRef.current.forEach((c) => URL.revokeObjectURL(c.url)), []);

  const pickRefAudio = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => setRefAudio({ name: file.name, size: file.size, dataUrl: String(reader.result) });
    reader.readAsDataURL(file);
  };

  const generate = async () => {
    const input = text.trim();
    if (!input || generating || !effectiveModel) return;
    setGenerating(true);
    setError("");
    try {
      const body: Record<string, unknown> = { model: effectiveModel, input, speed };
      if (isIndexTts) {
        if (!refAudio) throw new Error("IndexTTS 声音克隆需要先上传参考音频");
        body.reference_audio = refAudio.dataUrl;
        body.reference_text = "";
      } else if (isKokoro) {
        body.voice = voice === CUSTOM_VOICE ? customVoice.trim() || KOKORO_VOICES[0] : voice;
      }
      const res = await fetch("/v1/audio/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        let msg = `合成失败 (HTTP ${res.status})`;
        try {
          const data = await res.json();
          msg = data?.error?.message ?? data?.error ?? msg;
        } catch {}
        throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
      }
      const blob = await res.blob();
      if (blob.size === 0) throw new Error("服务端返回了空音频");
      const url = URL.createObjectURL(blob);
      setClips((prev) => [{ id: newId(), url, name: clipName(effectiveModel), model: effectiveModel, size: blob.size, at: Date.now() }, ...prev].slice(0, 10));
      pushToast({ type: "success", title: "语音合成完成", description: effectiveModel });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const selectCls = "h-9 px-2 rounded-lg border border-border bg-card text-xs text-foreground focus:outline-none focus:border-ring";

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Volume2 className="h-4.5 w-4.5 text-primary" />
            <h2 className="text-sm font-semibold">语音合成设置</h2>
          </div>

          <label className="block text-xs text-muted-foreground">
            <span className="block mb-1.5">TTS 模型（自动检测）</span>
            <select value={effectiveModel} onChange={(e) => setModel(e.target.value)} className={cn(selectCls, "w-full font-mono")}>
              {ttsModelIds.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>

          {isKokoro && (
            <div className="space-y-2">
              <label className="block text-xs text-muted-foreground">
                <span className="block mb-1.5">预设音色（Kokoro）</span>
                <select value={voice} onChange={(e) => setVoice(e.target.value)} className={cn(selectCls, "w-full font-mono")}>
                  {KOKORO_VOICES.map((v) => <option key={v} value={v}>{v}</option>)}
                  <option value={CUSTOM_VOICE}>自定义音色…</option>
                </select>
              </label>
              {voice === CUSTOM_VOICE && (
                <input
                  value={customVoice}
                  onChange={(e) => setCustomVoice(e.target.value)}
                  placeholder="输入自定义音色 ID，如 zm_001"
                  className={cn(selectCls, "w-full")}
                />
              )}
            </div>
          )}

          {isIndexTts && (
            <div className="space-y-2">
              <span className="block text-xs text-muted-foreground">参考音频（IndexTTS 声音克隆）</span>
              {refAudio ? (
                <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-sunken px-3 py-2">
                  <Waves className="h-4 w-4 text-primary shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-xs text-foreground">{refAudio.name}</span>
                  <span className="text-[10px] text-subtle-foreground">{(refAudio.size / 1024).toFixed(0)} KiB</span>
                  <button onClick={() => setRefAudio(null)} aria-label="移除参考音频" className="p-1 rounded hover:bg-muted text-muted-foreground"><X className="h-3.5 w-3.5" /></button>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 h-20 rounded-lg border border-dashed border-border-strong text-xs text-muted-foreground cursor-pointer hover:border-primary/50 hover:text-foreground transition-colors">
                  点击上传参考音频（wav / mp3，5–15 秒效果最佳）
                  <input type="file" accept="audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) pickRefAudio(f); e.target.value = ""; }} />
                </label>
              )}
              <p className="text-[10px] leading-relaxed text-subtle-foreground">
                参考音频以 base64 放入请求体 <code className="font-mono">reference_audio</code> 字段，需服务端支持 IndexTTS 克隆载荷。
              </p>
            </div>
          )}

          <label className="block text-xs text-muted-foreground">
            <span className="flex justify-between mb-1.5"><span>语速</span><span className="font-mono text-foreground">{speed.toFixed(2)}×</span></span>
            <input type="range" min={0.5} max={2} step={0.05} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full accent-[var(--primary)]" />
          </label>

          <label className="block text-xs text-muted-foreground">
            <span className="block mb-1.5">合成文本</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              placeholder="输入需要朗读的文本…"
              className="w-full resize-y rounded-lg border border-border bg-background p-2.5 text-[13px] leading-relaxed text-foreground placeholder:text-placeholder focus:outline-none focus:border-ring"
            />
          </label>

          {error && <p className="text-xs text-destructive-fg">{error}</p>}

          <button
            onClick={() => void generate()}
            disabled={generating || !text.trim()}
            className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-lg bg-primary text-primary-foreground text-[13px] font-medium hover:bg-primary-hover disabled:opacity-40 transition-colors"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />}
            {generating ? "合成中…" : "生成语音"}
          </button>
        </section>

        <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Download className="h-4.5 w-4.5 text-primary" />
            <h2 className="text-sm font-semibold">合成结果</h2>
            {clips.length > 0 && (
              <button
                onClick={() => { clipsRef.current.forEach((c) => URL.revokeObjectURL(c.url)); setClips([]); }}
                className="ml-auto inline-flex items-center gap-1 text-[11px] text-subtle-foreground hover:text-destructive-fg"
              >
                <Trash2 className="h-3 w-3" /> 清空
              </button>
            )}
          </div>
          {clips.length === 0 ? (
            <p className="py-10 text-center text-xs text-subtle-foreground">生成的音频会显示在这里（保留最近 10 条）</p>
          ) : (
            <div className="space-y-3">
              {clips.map((clip, idx) => (
                <div key={clip.id} className={cn("rounded-lg border p-3 space-y-2", idx === 0 ? "border-primary/40 bg-primary/5" : "border-border bg-surface-sunken")}>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-mono text-foreground">{clip.model}</span>
                    <span className="text-subtle-foreground">{formatRelativeTime(clip.at)} · {(clip.size / 1024).toFixed(0)} KiB</span>
                    <a
                      href={clip.url}
                      download={clip.name}
                      className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded border border-border text-muted-foreground hover:text-foreground hover:border-border-strong transition-colors"
                    >
                      <Download className="h-3 w-3" /> 下载音频
                    </a>
                  </div>
                  <audio controls src={clip.url} className="w-full h-9" preload="metadata" />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}