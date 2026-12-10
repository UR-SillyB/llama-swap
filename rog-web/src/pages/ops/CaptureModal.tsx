import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { swapApi } from "@/lib/api";
import type { ReqRespCapture } from "@/lib/types";
import { EmptyState } from "./opsUi";

function decodeBody(raw: string): string {
  if (!raw) return "（空）";
  try {
    const binary = atob(raw);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return text;
    }
  } catch {
    return raw;
  }
}

function HeaderList({ headers }: { headers: Record<string, string> }) {
  const entries = Object.entries(headers ?? {});
  if (entries.length === 0) return <div className="text-subtle-foreground">（无）</div>;
  return (
    <div className="flex flex-col gap-0.5">
      {entries.map(([k, v]) => (
        <div key={k} className="break-all">
          <span className="text-info-fg">{k}</span>: <span className="text-muted-foreground">{v}</span>
        </div>
      ))}
    </div>
  );
}

function BodyBlock({ title, raw }: { title: string; raw: string }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-medium text-muted-foreground">{title}</div>
      <pre className="max-h-64 overflow-auto rounded-lg border border-border bg-surface-sunken p-3 text-[11px] leading-relaxed whitespace-pre-wrap break-all">
        {decodeBody(raw)}
      </pre>
    </div>
  );
}

export function CaptureModal({ captureId, onClose }: { captureId: string | null; onClose: () => void }) {
  const [capture, setCapture] = useState<ReqRespCapture | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!captureId) return;
    let dead = false;
    setCapture(null);
    setError(null);
    void swapApi
      .getCapture(captureId)
      .then((c) => !dead && setCapture(c))
      .catch((err: Error) => !dead && setError(err.message));
    return () => {
      dead = true;
    };
  }, [captureId]);

  useEffect(() => {
    if (!captureId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [captureId, onClose]);

  if (!captureId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold">请求抓包</div>
            <div className="truncate text-[11px] text-subtle-foreground">
              #{captureId} {capture?.req_path ?? ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border p-1.5 text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
            title="关闭"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {error ? (
            <EmptyState>加载抓包失败：{error}</EmptyState>
          ) : !capture ? (
            <EmptyState>加载中…</EmptyState>
          ) : (
            <div className="flex flex-col gap-4 text-xs">
              <div>
                <div className="mb-1 text-[11px] font-medium text-muted-foreground">请求头</div>
                <div className="rounded-lg border border-border bg-surface-sunken p-3">
                  <HeaderList headers={capture.req_headers} />
                </div>
              </div>
              <BodyBlock title="请求体" raw={capture.req_body} />
              <div>
                <div className="mb-1 text-[11px] font-medium text-muted-foreground">响应头</div>
                <div className="rounded-lg border border-border bg-surface-sunken p-3">
                  <HeaderList headers={capture.resp_headers} />
                </div>
              </div>
              <BodyBlock title="响应体" raw={capture.resp_body} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}