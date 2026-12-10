import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { swapApi } from "@/lib/api";
import type { TailcatStatus } from "@/lib/types";
import { cn } from "@/lib/format";
import { EmbeddingsLab, RerankLab } from "./ApiLab";
import { SectionCard } from "./opsUi";

const BASE = typeof window !== "undefined" ? window.location.origin : "";

interface EndpointDoc {
  name: string;
  method: "POST" | "GET";
  path: string;
  desc: string;
  curl: string;
}

const ENDPOINTS: EndpointDoc[] = [
  {
    name: "OpenAI Chat Completions",
    method: "POST",
    path: "/v1/chat/completions",
    desc: "对话补全，支持流式（stream: true）与工具调用",
    curl: `curl ${BASE}/v1/chat/completions \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "<model-id>", "messages": [{"role": "user", "content": "你好"}]}'`,
  },
  {
    name: "OpenAI Embeddings",
    method: "POST",
    path: "/v1/embeddings",
    desc: "文本向量化，需模型声明 embeddings 能力",
    curl: `curl ${BASE}/v1/embeddings \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "<model-id>", "input": "你好"}'`,
  },
  {
    name: "Rerank 重排序",
    method: "POST",
    path: "/rerank",
    desc: "对候选文档按查询相关度打分排序",
    curl: `curl ${BASE}/rerank \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "<model-id>", "query": "查询", "documents": ["文档 A", "文档 B"]}'`,
  },
  {
    name: "Audio Speech（TTS）",
    method: "POST",
    path: "/v1/audio/speech",
    desc: "文本转语音，输出音频流",
    curl: `curl ${BASE}/v1/audio/speech \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "<model-id>", "input": "你好", "voice": "alloy"}' \\\n  -o speech.wav`,
  },
  {
    name: "Audio Transcriptions（ASR）",
    method: "POST",
    path: "/v1/audio/transcriptions",
    desc: "语音转文字，multipart 上传音频文件",
    curl: `curl ${BASE}/v1/audio/transcriptions \\\n  -H "Content-Type: multipart/form-data" \\\n  -F "file=@audio.wav" -F "model=<model-id>"`,
  },
  {
    name: "ComfyUI 图像网关",
    method: "POST",
    path: "/upstream/image-gateway",
    desc: "文生图 / 图生图工作流网关（异步任务）",
    curl: `curl ${BASE}/upstream/image-gateway/api/status`,
  },
  {
    name: "MinerU 文档解析网关",
    method: "POST",
    path: "/upstream/mineru-gateway",
    desc: "PDF / 扫描件解析为 Markdown，支持批量任务",
    curl: `curl ${BASE}/upstream/mineru-gateway/api/status`,
  },
];

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable (insecure context)
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
      title="复制 curl 命令"
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
      {copied ? "已复制" : "复制"}
    </button>
  );
}

function EndpointDirectory() {
  return (
    <SectionCard title="API Endpoint 目录" action={<span className="text-[11px] text-subtle-foreground">Base URL: {BASE}</span>} bodyClassName="divide-y divide-border">
      {ENDPOINTS.map((ep) => (
        <div key={ep.path} className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                ep.method === "GET" ? "bg-info/10 text-info-fg" : "bg-success/10 text-success-fg",
              )}
            >
              {ep.method}
            </span>
            <code className="text-xs font-medium">{ep.path}</code>
            <span className="text-xs text-muted-foreground">{ep.name}</span>
            <span className="ml-auto">
              <CopyButton text={ep.curl} />
            </span>
          </div>
          <div className="mt-1 text-[11px] text-subtle-foreground">{ep.desc}</div>
          <pre className="mt-2 overflow-x-auto rounded-lg border border-border bg-surface-sunken p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
            {ep.curl}
          </pre>
        </div>
      ))}
    </SectionCard>
  );
}

export function DeveloperTab() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <EndpointDirectory />
        </div>
        <div className="flex flex-col gap-4 xl:col-span-5">
          <RerankLab />
          <EmbeddingsLab />
        </div>
      </div>
      <TailcatCard />
    </div>
  );
}

function TailcatCard() {
  const [status, setStatus] = useState<TailcatStatus | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let dead = false;
    void swapApi
      .getTailcat()
      .then((s) => !dead && setStatus(s))
      .catch(() => {})
      .finally(() => !dead && setLoaded(true));
    return () => {
      dead = true;
    };
  }, []);

  return (
    <SectionCard title="Tailcat 状态" bodyClassName="px-4 py-3">
      {!loaded ? (
        <span className="text-xs text-subtle-foreground">加载中…</span>
      ) : !status || !status.enabled ? (
        <span className="text-xs text-muted-foreground">Tailcat 未启用（在配置中开启后可远程唤醒/管理模型）</span>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
          <span className="rounded-md bg-success/10 px-1.5 py-0.5 text-success-fg">已启用</span>
          <span className="text-muted-foreground">监听地址：{status.address || "—"}</span>
          <span className="text-muted-foreground">暴露模型：{status.models.length} 个</span>
          {status.models.length > 0 ? (
            <span className="w-full break-words text-subtle-foreground">{status.models.join(", ")}</span>
          ) : null}
        </div>
      )}
    </SectionCard>
  );
}