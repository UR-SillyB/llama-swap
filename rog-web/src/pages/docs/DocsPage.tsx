import { useEffect, useState, type ReactNode } from "react";
import { FileText, Layers } from "lucide-react";
import { SpaceSidebar, type SpaceSidebarItem } from "@/components/layout/SpaceSidebar";
import { mineruApi, type MineruStatus } from "@/lib/api";
import { cn } from "@/lib/format";
import { DocsWorkspace } from "./DocsWorkspace";

function StatusBadge({ tone, children }: { tone: "success" | "primary" | "warning" | "info" | "muted"; children: ReactNode }) {
  const tones: Record<string, string> = {
    success: "border-success/25 bg-success/10 text-success-fg",
    primary: "border-primary/25 bg-primary/10 text-primary",
    warning: "border-warning/25 bg-warning/10 text-warning-fg",
    info: "border-info/25 bg-info/10 text-info-fg",
    muted: "border-border bg-muted/60 text-muted-foreground",
  };
  return (
    <span className={cn("flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium w-full whitespace-nowrap overflow-hidden", tones[tone])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current shrink-0" />
      <span className="inline-flex items-center gap-1 truncate">{children}</span>
    </span>
  );
}

export function DocsPage() {
  const [filter, setFilter] = useState<"all" | "active">("all");
  const [status, setStatus] = useState<MineruStatus | null>(null);

  useEffect(() => {
    let live = true;
    const poll = () => {
      mineruApi
        .getStatus()
        .then((next) => {
          if (live) setStatus(next);
        })
        .catch(() => {});
    };
    poll();
    const iv = window.setInterval(poll, 8000);
    return () => {
      live = false;
      window.clearInterval(iv);
    };
  }, []);

  const running = status?.batch.running_count ?? 0;
  const queued = status?.batch.queued_files ?? 0;
  const engineState = status?.engine_state;

  const activeBadge =
    running > 0 || queued > 0 ? (
      <span className="ml-auto inline-flex items-center px-1.5 py-px rounded-full bg-primary/15 text-primary text-[10px] font-semibold tabular-nums">
        {running + queued}
      </span>
    ) : undefined;

  const items: SpaceSidebarItem[] = [
    {
      key: "all",
      label: "全部文档",
      icon: FileText,
      active: filter === "all",
      onClick: () => setFilter("all"),
    },
    {
      key: "active",
      label: "进行中",
      icon: Layers,
      active: filter === "active",
      onClick: () => setFilter("active"),
      badge: activeBadge,
    },
  ];

  const footer = (
    <div className="space-y-1.5">
      {engineState === "ready" ? (
        <StatusBadge tone="primary">引擎：解析中</StatusBadge>
      ) : engineState === "starting" ? (
        <StatusBadge tone="warning">引擎：唤醒中</StatusBadge>
      ) : (
        <StatusBadge tone="muted">引擎：待命</StatusBadge>
      )}
      {status?.oss_enabled && <StatusBadge tone="info">OSS 已启用</StatusBadge>}
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col md:flex-row">
      <SpaceSidebar title="文档解析" items={items} footer={footer} />
      <DocsWorkspace filter={filter} />
    </div>
  );
}

export default DocsPage;
