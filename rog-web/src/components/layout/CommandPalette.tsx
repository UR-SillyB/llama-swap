import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  FileText,
  Home,
  Layers,
  MessageSquare,
  Moon,
  Palette,
  Power,
  Search,
  Sun,
  Zap,
} from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { cn } from "@/lib/format";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof Home;
  run: () => void;
}

export function CommandPalette() {
  const navigate = useNavigate();
  const open = usePlatformStore((s) => s.cmdOpen);
  const setOpen = usePlatformStore((s) => s.setCmdOpen);
  const models = usePlatformStore((s) => s.models);
  const isDark = usePlatformStore((s) => s.isDark);
  const toggleDark = usePlatformStore((s) => s.toggleDark);
  const unloadAllModels = usePlatformStore((s) => s.unloadAllModels);
  const loadModel = usePlatformStore((s) => s.loadModel);
  const unloadModel = usePlatformStore((s) => s.unloadModel);

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!usePlatformStore.getState().cmdOpen);
      } else if (e.key === "Escape" && usePlatformStore.getState().cmdOpen) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const nav: PaletteItem[] = [
      { id: "nav-home", group: "空间导航", label: "首页 · 平台总览", hint: "/", icon: Home, run: () => navigate("/") },
      { id: "nav-chat", group: "空间导航", label: "对话与语音 · 文本 / TTS / ASR / 翻译", hint: "/chat", icon: MessageSquare, run: () => navigate("/chat") },
      { id: "nav-studio", group: "空间导航", label: "图像与视频 · AI 视觉创作台", hint: "/studio", icon: Palette, run: () => navigate("/studio") },
      { id: "nav-docs", group: "空间导航", label: "文档解析 · 单文档 & 批量后台队列", hint: "/docs", icon: FileText, run: () => navigate("/docs") },
      { id: "nav-ops", group: "空间导航", label: "运维控制台 · 运行总览", hint: "/ops", icon: Activity, run: () => navigate("/ops") },
      { id: "nav-ops-models", group: "空间导航", label: "运维控制台 · 模型调度", hint: "/ops/models", icon: Layers, run: () => navigate("/ops/models") },
      { id: "nav-ops-monitor", group: "空间导航", label: "运维控制台 · 算力与监控", hint: "/ops/monitor", icon: Zap, run: () => navigate("/ops/monitor") },
    ];

    const actions: PaletteItem[] = [
      {
        id: "act-theme",
        group: "快捷操作",
        label: isDark ? "切换为浅色外观" : "切换为深色外观",
        icon: isDark ? Sun : Moon,
        run: () => toggleDark(),
      },
      {
        id: "act-unload-all",
        group: "快捷操作",
        label: "一键释放全部活跃模型显存",
        hint: "POST /api/models/unload",
        icon: Power,
        run: () => void unloadAllModels(),
      },
    ];

    const modelItems: PaletteItem[] = models
      .filter((m) => !m.unlisted)
      .slice(0, 24)
      .map((m) => ({
        id: `model-${m.id}`,
        group: "模型快速控制",
        label: `${m.state === "ready" ? "卸载" : "唤醒"} ${m.id}`,
        hint: m.state === "ready" ? "运行中" : "已停止",
        icon: Layers,
        run: () => void (m.state === "ready" ? unloadModel(m.id) : loadModel(m.id)),
      }));

    const all = [...nav, ...actions, ...modelItems];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 14);
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint ?? "").toLowerCase().includes(q),
    );
  }, [models, isDark, query, navigate, toggleDark, unloadAllModels, loadModel, unloadModel]);

  if (!open) return null;

  const execute = (item: PaletteItem) => {
    setOpen(false);
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-start justify-center pt-[14vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-border">
          <Search className="h-4 w-4 text-muted-foreground shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && items[activeIdx]) {
                e.preventDefault();
                execute(items[activeIdx]);
              }
            }}
            placeholder="跳转空间、搜索模型或执行快捷操作…"
            className="w-full bg-transparent text-sm outline-none placeholder:text-placeholder"
          />
          <kbd className="px-1.5 py-0.5 rounded border border-border text-[10px] font-mono text-subtle-foreground">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">没有匹配的结果</div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => execute(item)}
                  className={cn(
                    "w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer",
                    idx === activeIdx
                      ? "bg-primary/10 text-foreground"
                      : "text-muted-foreground hover:bg-accent/60",
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className={cn("h-4 w-4 shrink-0", idx === activeIdx ? "text-primary" : "text-muted-foreground")} />
                    <span className="truncate font-medium text-foreground">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.hint && (
                      <span className="font-mono text-[11px] text-subtle-foreground">{item.hint}</span>
                    )}
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-subtle-foreground">
                      {item.group}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
