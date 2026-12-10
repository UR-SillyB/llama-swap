import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  FileText,
  Home,
  MessageSquare,
  Moon,
  Palette,
  Search,
  Sun,
} from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { GpuCapsule } from "./GpuCapsule";
import { cn } from "@/lib/format";

export const PRIMARY_SPACES = [
  { path: "/", label: "首页", icon: Home, exact: true },
  { path: "/chat", label: "对话与语音", icon: MessageSquare, exact: false },
  { path: "/studio", label: "图像与视频", icon: Palette, exact: false },
  { path: "/docs", label: "文档解析", icon: FileText, exact: false },
  { path: "/ops", label: "运维控制台", icon: Activity, exact: false },
] as const;

export function GlobalTopbar() {
  const { pathname } = useLocation();
  const isDark = usePlatformStore((s) => s.isDark);
  const toggleDark = usePlatformStore((s) => s.toggleDark);
  const setCmdOpen = usePlatformStore((s) => s.setCmdOpen);
  const siteTitle = usePlatformStore((s) => s.siteTitle);
  const activeAlerts = usePlatformStore((s) => s.alerts?.active_count ?? 0);

  const isSpaceActive = (path: string, exact: boolean) => {
    if (exact) return pathname === "/" || pathname === "";
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-border bg-card/85 backdrop-blur-md">
      <div className="h-full max-w-[1680px] mx-auto px-3 sm:px-5 flex items-center justify-between gap-3">
        {/* Brand */}
        <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
          <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shadow-xs group-hover:bg-primary-hover transition-colors">
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.1">
              <path d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z" strokeLinejoin="round" />
              <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
            </svg>
          </div>
          <span className="hidden lg:inline text-sm font-semibold tracking-tight text-foreground">{siteTitle}</span>
        </Link>

        {/* 5 Primary Spaces */}
        <nav className="hidden md:flex items-center h-full gap-1" aria-label="主导航">
          {PRIMARY_SPACES.map(({ path, label, icon: Icon, exact }) => {
            const active = isSpaceActive(path, exact);
            return (
              <Link
                key={path}
                to={path}
                className={cn(
                  "relative h-full inline-flex items-center gap-1.5 px-3 text-[13px] font-medium transition-colors",
                  active
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className={cn("h-4 w-4", active ? "text-primary" : "text-muted-foreground")} />
                <span>{label}</span>
                {path === "/ops" && activeAlerts > 0 && (
                  <span className="ml-0.5 inline-flex items-center justify-center h-4 min-w-4 px-1 rounded-full bg-destructive text-white text-[10px] font-semibold">
                    {activeAlerts}
                  </span>
                )}
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-primary" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right Utility Cluster */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="inline-flex items-center gap-2 h-8 px-2.5 rounded-lg border border-border bg-surface-sunken hover:bg-accent/70 text-xs text-muted-foreground transition-colors cursor-pointer"
            title="快速搜索与命令面板 (⌘K)"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">搜索空间或模型…</span>
            <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-card border border-border text-[10px] font-mono text-subtle-foreground">
              ⌘K
            </kbd>
          </button>

          <GpuCapsule />

          <button
            type="button"
            onClick={toggleDark}
            className="h-8 w-8 rounded-lg border border-border bg-card/80 hover:bg-accent/70 inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title={isDark ? "切换浅色模式" : "切换深色模式"}
            aria-label="切换明暗主题"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
