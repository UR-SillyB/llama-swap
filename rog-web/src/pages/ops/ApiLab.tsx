import { useState } from "react";
import { Play, Search, Sparkles } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";

function useModelPicker(capability: "reranker" | "embeddings") {
  const models = usePlatformStore((s) => s.models);
  return models.filter((m) => !m.unlisted && m.capabilities?.[capability]);
}

function LabError({ message }: { message: string }) {
  return <div className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-[11px] text-destructive-fg break-words">{message}</div>;
}

export function RerankLab() {
  const candidates = useModelPicker("reranker");
  const [model, setModel] = useState("");
  const [query, setQuery] = useState("");
  const [docs, setDocs] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ latencyMs: number; items: Array<{ index: number; score: number; text?: string }> } | null>(null);

  const selected = model || candidates[0]?.id || "";
  const run = async () => {
    if (!selected || !query.trim()) return;
    setBusy(true);
    setError(null);
    const documents = docs.split("\n").map((d) => d.trim()).filter(Boolean);
    const t0 = performance.now();
    try {
      const res = await fetch("/rerank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: selected, query, documents, top_n: documents.length || undefined }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
      const latencyMs = performance.now() - t0;
      const raw = (body?.results ?? []) as Array<Record<string, unknown>>;
      setResult({
        latencyMs,
        items: raw.map((r) => ({
          index: Number(r.index ?? 0),
          score: Number(r.relevance_score ?? 0),
          text: typeof r.document === "string" ? r.document : (r.document as { text?: string } | undefined)?.text,
        })),
      });
    } catch (err) {
      setError((err as Error).message);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Search className="h-4 w-4 text-info" /> Rerank 测试台
      </div>
      <div className="mt-3 flex flex-col gap-2">
        <select
          value={selected}
          onChange={(e) => setModel(e.target.value)}
          className="h-8 rounded-lg border border-border bg-card px-2 text-xs outline-none focus:border-ring cursor-pointer"
        >
          {candidates.length === 0 ? <option value="">未找到 reranker 模型</option> : null}
          {candidates.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id}
            </option>
          ))}
        </select>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="查询语句，例如：如何重置熔断？"
          className="h-8 rounded-lg border border-border bg-card px-2.5 text-xs outline-none placeholder:text-placeholder focus:border-ring"
        />
        <textarea
          value={docs}
          onChange={(e) => setDocs(e.target.value)}
          rows={4}
          placeholder={"候选文档，每行一条：\n熔断器触发后模型会被暂时拉黑\n重置熔断可立即恢复调度"}
          className="w-full resize-y rounded-lg border border-border bg-card px-2.5 py-2 text-xs outline-none placeholder:text-placeholder focus:border-ring"
        />
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy || !selected || !query.trim()}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-40 cursor-pointer"
        >
          <Play className="h-3 w-3" /> {busy ? "请求中…" : "发送 /rerank"}
        </button>
      </div>
      {error ? <LabError message={error} /> : null}
      {result ? (
        <div className="mt-3">
          <div className="text-[11px] text-subtle-foreground tabular-nums">耗时 {result.latencyMs.toFixed(0)} ms · {result.items.length} 条结果</div>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {result.items.map((item, i) => (
              <div key={i} className="rounded-lg border border-border px-2.5 py-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground tabular-nums">#{item.index}</span>
                  <span className="font-medium text-link tabular-nums">{item.score.toFixed(4)}</span>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.min(100, Math.max(0, item.score * 100))}%` }} />
                </div>
                {item.text ? <div className="mt-1 break-words text-muted-foreground">{item.text.slice(0, 120)}</div> : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function EmbeddingsLab() {
  const candidates = useModelPicker("embeddings");
  const [model, setModel] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ latencyMs: number; count: number; dims: number; preview: number[] } | null>(null);

  const selected = model || candidates[0]?.id || "";
  const run = async () => {
    if (!selected || !input.trim()) return;
    setBusy(true);
    setError(null);
    const t0 = performance.now();
    try {
      const res = await fetch("/v1/embeddings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: selected, input }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
      const latencyMs = performance.now() - t0;
      const data = (body?.data ?? []) as Array<{ embedding?: number[] }>;
      const first = data[0]?.embedding ?? [];
      setResult({ latencyMs, count: data.length, dims: first.length, preview: first.slice(0, 6) });
    } catch (err) {
      setError((err as Error).message);
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Sparkles className="h-4 w-4 text-info" /> Embeddings 测试台
      </div>
      <div className="mt-3 flex flex-col gap-2">
        <select
          value={selected}
          onChange={(e) => setModel(e.target.value)}
          className="h-8 rounded-lg border border-border bg-card px-2 text-xs outline-none focus:border-ring cursor-pointer"
        >
          {candidates.length === 0 ? <option value="">未找到 embeddings 模型</option> : null}
          {candidates.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id}
            </option>
          ))}
        </select>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={4}
          placeholder="输入要向量化的文本…"
          className="w-full resize-y rounded-lg border border-border bg-card px-2.5 py-2 text-xs outline-none placeholder:text-placeholder focus:border-ring"
        />
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy || !selected || !input.trim()}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-40 cursor-pointer"
        >
          <Play className="h-3 w-3" /> {busy ? "请求中…" : "发送 /v1/embeddings"}
        </button>
      </div>
      {error ? <LabError message={error} /> : null}
      {result ? (
        <div className="mt-3 rounded-lg border border-border bg-surface-sunken px-3 py-2 text-[11px] tabular-nums text-muted-foreground">
          <div>耗时 {result.latencyMs.toFixed(0)} ms · {result.count} 个向量 · 维度 {result.dims}</div>
          <div className="mt-1 break-all font-mono">[{result.preview.map((v) => v.toFixed(4)).join(", ")}{result.dims > 6 ? ", …" : ""}]</div>
        </div>
      ) : null}
    </div>
  );
}
