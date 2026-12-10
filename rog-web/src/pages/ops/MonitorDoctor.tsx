import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Lightbulb, RefreshCw, Stethoscope, XCircle } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn, formatRelativeTime } from "@/lib/format";
import type { DoctorReport } from "@/lib/types";
import { EmptyState, SectionCard } from "./opsUi";

const STATUS_META = {
  pass: { icon: CheckCircle2, tone: "text-success", label: "通过" },
  warn: { icon: AlertTriangle, tone: "text-warning", label: "警告" },
  fail: { icon: XCircle, tone: "text-destructive", label: "失败" },
  info: { icon: Info, tone: "text-info", label: "信息" },
} as const;

export function MonitorDoctor() {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await swapApi.getDoctor());
    } catch (err) {
      setReport(null);
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  return (
    <SectionCard
      title={
        <span className="inline-flex items-center gap-2">
          <Stethoscope className="h-4 w-4 text-info" /> 硬件体检
        </span>
      }
      action={
        <div className="flex items-center gap-2">
          {report ? (
            <span className="text-[11px] text-subtle-foreground tabular-nums">
              {formatRelativeTime(report.timestamp)} · {report.os}/{report.arch} · {report.hostname}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void run()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} /> 重新体检
          </button>
        </div>
      }
      bodyClassName="p-4"
    >
      {error ? (
        <EmptyState>体检失败:{error}</EmptyState>
      ) : !report ? (
        <EmptyState>{loading ? "正在体检…" : "暂无体检结果"}</EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {(["pass", "warn", "fail", "info"] as const).map((key) => {
              const meta = STATUS_META[key];
              const Icon = meta.icon;
              return (
                <span
                  key={key}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-sunken px-2.5 py-1.5 text-xs",
                    key === "fail" && report.summary.fail > 0 && "border-destructive/40",
                  )}
                >
                  <Icon className={cn("h-3.5 w-3.5", meta.tone)} />
                  {meta.label}
                  <span className="font-semibold tabular-nums">{report.summary[key]}</span>
                </span>
              );
            })}
          </div>

          <div className="mt-3 flex flex-col gap-1.5">
            {report.checks.map((check) => {
              const meta = STATUS_META[check.status] ?? STATUS_META.info;
              const Icon = meta.icon;
              return (
                <div key={check.id} className="rounded-lg border border-border px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Icon className={cn("h-4 w-4 shrink-0", meta.tone)} />
                    <span className="font-medium">{check.name}</span>
                    {check.value ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">{check.value}</span>
                    ) : null}
                    <span className={cn("ml-auto text-[11px]", meta.tone)}>{meta.label}</span>
                  </div>
                  <div className="mt-1 break-words text-xs text-muted-foreground">{check.detail}</div>
                  {check.recommendation ? (
                    <div className="mt-1.5 flex items-start gap-1.5 rounded-md bg-surface-sunken px-2 py-1.5 text-[11px] text-muted-foreground">
                      <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-warning" />
                      {check.recommendation}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}
    </SectionCard>
  );
}