import { useState } from "react";
import { Moon, Pause, Play, Sun, MonitorSmartphone, Palette, Server, Type } from "lucide-react";
import { swapApi } from "@/lib/api";
import { cn, formatBytes, formatUptime } from "@/lib/format";
import { usePlatformStore } from "@/stores/platform";
import type { AccentTheme, ThemeMode } from "@/lib/types";
import { SectionCard } from "./opsUi";

const MODES: Array<{ key: ThemeMode; label: string; icon: typeof Sun }> = [
  { key: "light", label: "浅色", icon: Sun },
  { key: "dark", label: "深色", icon: Moon },
  { key: "system", label: "跟随系统", icon: MonitorSmartphone },
];

const ACCENTS: Array<{ key: AccentTheme; label: string; color: string }> = [
  { key: "default", label: "默认靛蓝", color: "#4F46E5" },
  { key: "ocean", label: "海洋", color: "#2563EB" },
  { key: "violet", label: "紫罗兰", color: "#7C3AED" },
  { key: "emerald", label: "翡翠绿", color: "#047857" },
  { key: "rose", label: "玫瑰红", color: "#E11D48" },
  { key: "amber", label: "琥珀橙", color: "#D97706" },
  { key: "slate", label: "石板灰", color: "#475569" },
  { key: "sunset", label: "落日橘", color: "#C2410C" },
];

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/60 py-2 text-xs last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right break-all tabular-nums">{value}</span>
    </div>
  );
}

export function SettingsTab() {
  const themeMode = usePlatformStore((s) => s.themeMode);
  const accentTheme = usePlatformStore((s) => s.accentTheme);
  const siteTitle = usePlatformStore((s) => s.siteTitle);
  const paused = usePlatformStore((s) => s.paused);
  const version = usePlatformStore((s) => s.version);
  const environment = usePlatformStore((s) => s.environment);
  const setThemeMode = usePlatformStore((s) => s.setThemeMode);
  const setAccentTheme = usePlatformStore((s) => s.setAccentTheme);
  const setSiteTitle = usePlatformStore((s) => s.setSiteTitle);
  const pushToast = usePlatformStore((s) => s.pushToast);

  const [titleDraft, setTitleDraft] = useState(siteTitle);

  const togglePause = async () => {
    try {
      await swapApi.setPaused(!paused);
    } catch (err) {
      pushToast({ type: "error", title: "切换代理状态失败", description: (err as Error).message });
    }
  };

  const commitTitle = () => {
    if (titleDraft.trim() && titleDraft !== siteTitle) {
      setSiteTitle(titleDraft);
      pushToast({ type: "success", title: "站点标题已更新" });
    } else {
      setTitleDraft(siteTitle);
    }
  };

  const server = environment?.server;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <Palette className="h-4 w-4 text-info" /> 外观模式
            </span>
          }
          bodyClassName="p-4"
        >
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setThemeMode(m.key)}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-xs transition-colors cursor-pointer",
                    themeMode === m.key
                      ? "border-primary bg-primary/10 text-link"
                      : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            <div className="mb-2 text-xs text-muted-foreground">主题色</div>
            <div className="flex flex-wrap gap-2">
              {ACCENTS.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  title={a.label}
                  onClick={() => setAccentTheme(a.key)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] transition-colors cursor-pointer",
                    accentTheme === a.key
                      ? "border-primary bg-primary/10 text-link"
                      : "border-border text-muted-foreground hover:border-border-strong",
                  )}
                >
                  <span className="h-3.5 w-3.5 rounded-full border border-black/10" style={{ background: a.color }} />
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <div className="mb-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Type className="h-3.5 w-3.5" /> 站点标题
            </div>
            <div className="flex gap-2">
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => e.key === "Enter" && commitTitle()}
                maxLength={40}
                className="h-8 flex-1 rounded-lg border border-border bg-card px-2.5 text-xs outline-none transition-colors focus:border-ring"
              />
              <button
                type="button"
                onClick={commitTitle}
                className="h-8 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-hover cursor-pointer"
              >
                保存
              </button>
            </div>
            <div className="mt-1.5 text-[11px] text-subtle-foreground">显示在浏览器标签与顶栏，立即生效并持久化到本地。</div>
          </div>
        </SectionCard>

        <SectionCard
          title={
            <span className="inline-flex items-center gap-2">
              <Server className="h-4 w-4 text-info" /> 代理服务
            </span>
          }
          bodyClassName="p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium">模型代理</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                {paused ? "已暂停：新请求将被拒绝，运行中的模型不受影响" : "运行中：正常调度与转发推理请求"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void togglePause()}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer",
                paused
                  ? "border-success/40 bg-success/10 text-success-fg hover:bg-success/20"
                  : "border-border text-muted-foreground hover:border-destructive hover:text-destructive-fg",
              )}
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              {paused ? "恢复代理" : "暂停代理"}
            </button>
          </div>
          {server?.draining ? (
            <div className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-[11px] text-warning-fg">
              服务器正在排空（draining）：不再接受新请求，等待在途请求完成。
            </div>
          ) : null}
        </SectionCard>
      </div>

      <SectionCard
        title={
          <span className="inline-flex items-center gap-2">
            <Server className="h-4 w-4 text-info" /> 版本与构建信息
          </span>
        }
        bodyClassName="px-4 py-2"
      >
        <InfoRow label="版本" value={version?.version ?? "—"} />
        <InfoRow label="Commit" value={version?.commit ?? "—"} />
        <InfoRow label="构建日期" value={version?.build_date ?? "—"} />
        {server ? (
          <>
            <InfoRow label="进程 PID" value={String(server.pid)} />
            <InfoRow label="运行时长" value={formatUptime(server.uptime_ms)} />
            <InfoRow label="Go 版本" value={server.go_version} />
            <InfoRow label="Goroutines" value={String(server.goroutines)} />
            <InfoRow label="Go 堆分配" value={formatBytes(server.go_alloc_bytes)} />
            {server.process_rss_bytes !== undefined ? (
              <InfoRow label="进程 RSS" value={formatBytes(server.process_rss_bytes)} />
            ) : null}
            {server.process_cpu_percent !== undefined ? (
              <InfoRow label="进程 CPU" value={`${server.process_cpu_percent.toFixed(1)}%`} />
            ) : null}
            <InfoRow label="在途请求" value={String(server.inflight_count)} />
          </>
        ) : (
          <InfoRow label="服务器信息" value="遥测未就绪" />
        )}
        {environment ? (
          <>
            <InfoRow label="操作系统" value={`${environment.os} / ${environment.arch}`} />
            <InfoRow label="环境" value={environment.environment_name ?? environment.environment} />
          </>
        ) : null}
      </SectionCard>
    </div>
  );
}