import type { ReactNode } from "react";
import { cn } from "@/lib/format";
import type { Model } from "@/lib/types";

export function ProgressBar({
  pct,
  tone,
  className,
}: {
  pct: number | undefined;
  tone?: string;
  className?: string;
}) {
  const auto =
    pct === undefined
      ? "bg-muted-foreground"
      : pct >= 88
        ? "bg-destructive"
        : pct >= 70
          ? "bg-warning"
          : "bg-primary";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div
        className={cn("h-full rounded-full transition-all duration-500", tone ?? auto)}
        style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }}
      />
    </div>
  );
}

const MODEL_STATE_TONES: Record<string, [string, string]> = {
  ready: ["运行中", "bg-success/10 text-success-fg"],
  starting: ["启动中", "bg-info/10 text-info-fg"],
  stopping: ["停止中", "bg-warning/10 text-warning-fg"],
  stopped: ["已停止", "bg-muted text-muted-foreground"],
  shutdown: ["已关闭", "bg-muted text-muted-foreground"],
  unknown: ["未知", "bg-muted text-muted-foreground"],
};

export function StateBadge({ model, className }: { model: Model; className?: string }) {
  const [label, tone] = MODEL_STATE_TONES[model.state] ?? MODEL_STATE_TONES.unknown;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium", tone, className)}>
      {label}
    </span>
  );
}

export function StatusPill({ code }: { code: number }) {
  const tone =
    code >= 200 && code < 300
      ? "bg-success/10 text-success-fg"
      : code >= 400
        ? "bg-destructive/10 text-destructive-fg"
        : "bg-warning/10 text-warning-fg";
  return (
    <span className={cn("inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums", tone)}>{code}</span>
  );
}

export function KpiCard({
  icon,
  title,
  badge,
  children,
}: {
  icon: ReactNode;
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 transition-colors hover:border-border-strong">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          {icon}
          {title}
        </div>
        {badge}
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: Array<{ key: T; label: string }>;
  value: T;
  onChange: (key: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex rounded-lg border border-border bg-muted p-0.5", className)}>
      {options.map((opt) => (
        <button
          key={opt.key}
          type="button"
          onClick={() => onChange(opt.key)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors cursor-pointer",
            value === opt.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border border-dashed border-border py-8 text-center text-xs text-subtle-foreground", className)}>
      {children}
    </div>
  );
}

export function SectionCard({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <div className={cn("rounded-xl border border-border bg-card", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return <th className={cn("px-2 py-2 text-left font-medium", className)}>{children}</th>;
}

export function GhostButton({
  children,
  onClick,
  danger,
  disabled,
  title,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
        danger
          ? "text-muted-foreground hover:border-destructive hover:text-destructive-fg"
          : "text-muted-foreground hover:border-primary hover:text-link",
        className,
      )}
    >
      {children}
    </button>
  );
}