// Canonical route registry for the Unified Layout Blueprint. The registry is
// the single source of truth for the ops sidebar, command palette, breadcrumbs,
// document.title and the 404 page. Hidden entries keep old bookmarks working;
// they are deliberately absent from navigable lists.
//
// LINK CONVENTION:
//   - In-app links are `<a href="/models" use:link>` - a router-style path
//     WITHOUT the leading "#". The `link` action turns it into "#/models".
//   - Plain anchors outside the router context use the hash form `href="#/models"`.
//   - Programmatic navigation uses `push()` / `replace()` from svelte-spa-router.
import { derived } from "svelte/store";
import type { Readable } from "svelte/store";
import type { Component } from "svelte";
import {
  Activity,
  Boxes,
  CircleQuestionMark,
  FerrisWheel,
  Gauge,
  LayoutDashboard,
  ScrollText,
  Settings,
  Terminal,
} from "@lucide/svelte";
import { helpAgentEnabled } from "../stores/api";

export type RouteLayout = "dashboard" | "detail" | "workbench" | "form";
export type NavGroup = "overview" | "core" | "observability" | "development" | "footer" | "hidden";

export interface RouteMeta {
  /** svelte-spa-router route pattern, e.g. "/models/:id". */
  path: string;
  /** Chinese title used by the sidebar, breadcrumbs and document.title. */
  title: string;
  icon?: Component;
  group: NavGroup;
  /** Parent route for breadcrumbs and the BackButton fallback. */
  parent?: string;
  layout: RouteLayout;
  /** Loaded on first visit and then kept mounted forever (/playground). */
  keepAlive?: boolean;
  /** Conditional display, e.g. helpAgentEnabled. */
  visible?: Readable<boolean>;
  /** Extra search terms for the command palette. */
  keywords?: string[];
  /** Lazy loader for the route chunk; keep-alive pages have none (App mounts them). */
  load?: () => Promise<{ default: Component }>;
}

export const routes: RouteMeta[] = [
  {
    path: "/",
    title: "运行总览",
    icon: LayoutDashboard,
    group: "overview",
    layout: "dashboard",
    load: () => import("../routes/Overview.svelte"),
    keywords: ["overview", "总览", "首页", "模型", "速度", "请求"],
  },
  {
    path: "/overview",
    title: "运行总览",
    group: "hidden",
    layout: "dashboard",
    load: () => import("../routes/Overview.svelte"),
  },
  {
    path: "/models",
    title: "模型调度",
    icon: Boxes,
    group: "core",
    layout: "dashboard",
    load: () => import("../routes/ModelsDash.svelte"),
    keywords: ["models", "模型管理", "加载", "卸载", "调度"],
  },
  {
    path: "/models/:id",
    // Title resolves to the model's name at runtime (routeTitleFor).
    title: "模型详情",
    group: "hidden",
    parent: "/models",
    layout: "detail",
    load: () => import("../routes/ModelDetail.svelte"),
  },
  {
    path: "/monitor",
    title: "算力与监控",
    icon: Gauge,
    group: "core",
    layout: "dashboard",
    load: () => import("../routes/Monitor.svelte"),
    keywords: ["monitor", "performance", "gpu", "性能", "监控", "硬件"],
  },
  {
    path: "/performance",
    title: "算力与监控",
    group: "hidden",
    layout: "dashboard",
    load: () => import("../routes/Monitor.svelte"),
  },
  {
    path: "/hardware",
    title: "算力与监控",
    group: "hidden",
    layout: "dashboard",
    load: () => import("../routes/Monitor.svelte"),
  },
  {
    path: "/activity",
    title: "请求与诊断",
    icon: Activity,
    group: "observability",
    layout: "dashboard",
    load: () => import("../routes/Activity.svelte"),
    keywords: ["requests", "activity", "抓包", "请求", "诊断"],
  },
  {
    path: "/logs",
    title: "运行日志",
    icon: ScrollText,
    group: "observability",
    layout: "workbench",
    load: () => import("../routes/LogViewer.svelte"),
    keywords: ["logs", "日志", "proxy", "upstream"],
  },
  {
    path: "/developer",
    title: "接入与调试",
    icon: Terminal,
    group: "development",
    layout: "dashboard",
    load: () => import("../routes/Developer.svelte"),
    keywords: ["developer", "api", "调试", "重排", "并发", "生图", "tailcat"],
  },
  {
    path: "/tailcat",
    title: "Tailcat 远程组网",
    group: "hidden",
    layout: "dashboard",
    load: () => import("../routes/Developer.svelte"),
  },
  {
    path: "/settings",
    title: "系统设置",
    icon: Settings,
    group: "footer",
    layout: "form",
    load: () => import("../routes/Settings.svelte"),
    keywords: ["settings", "配置", "主题"],
  },
  {
    path: "/playground",
    title: "对话与语音",
    icon: FerrisWheel,
    group: "hidden",
    layout: "workbench",
    keepAlive: true,
    keywords: ["playground", "chat", "对话", "语音", "文档问答"],
  },
  {
    path: "/help",
    title: "文档问答助手",
    icon: CircleQuestionMark,
    group: "hidden",
    layout: "workbench",
    visible: helpAgentEnabled,
    load: () => import("../routes/Help.svelte"),
    keywords: ["help", "docs", "文档", "助手"],
  },
  {
    path: "*",
    title: "页面不存在",
    group: "hidden",
    layout: "dashboard",
    // No load: App.svelte renders routes/NotFound.svelte directly.
  },
];

// Dev-only kit showcase. import.meta.env.DEV is replaced with false in
// production builds, so the dynamic import below is dead-code-eliminated and
// no Kit chunk ever ships. Registered BEFORE the "*" catch-all so the router
// (first-match-wins) can reach it.
// @ts-expect-error this project has no vite/client types reference
if (import.meta.env.DEV) {
  routes.splice(Math.max(0, routes.length - 1), 0, {
    path: "/dev/kit",
    title: "组件库",
    group: "hidden",
    layout: "dashboard",
    load: () => import("../routes/dev/Kit.svelte"),
    keywords: ["kit", "组件"],
  });
}

const routesByPath = new Map(routes.map((route) => [route.path, route]));

/** Registry entry for a route pattern ("/models/:id"), if any. */
export function findRoute(pattern: string): RouteMeta | undefined {
  return routesByPath.get(pattern);
}

/** Parent path of a route pattern, for breadcrumbs and the back fallback. */
export function parentOf(pattern: string): string | undefined {
  return routesByPath.get(pattern)?.parent;
}

/**
 * Page title for a concrete location ("/models/qwen3"): model detail resolves
 * to the model's name (or raw id when no name/model is given), registry
 * entries to their title, anything else to the 404 title.
 */
export function routeTitleFor(location: string, modelName?: string): string {
  if (location.startsWith("/models/")) {
    if (modelName) return modelName;
    try {
      const id = decodeURIComponent(location.slice("/models/".length));
      return id || "模型";
    } catch {
      return "模型";
    }
  }
  return routesByPath.get(location)?.title ?? "页面不存在";
}

/** True for hrefs the hash router handles ("/x" or "#/x"); false for external URLs. */
export function isInternal(href: string): boolean {
  return href.startsWith("/") || href.startsWith("#/");
}

const conditionalRoutes = routes.filter((route) => route.visible);

/** path -> true/false for every route that declares `visible`. */
export const routeVisibility: Readable<Map<string, boolean>> = derived(
  conditionalRoutes.map((route) => route.visible!),
  (values) => {
    const map = new Map<string, boolean>();
    conditionalRoutes.forEach((route, i) => map.set(route.path, values[i]));
    return map;
  },
);

/** Registry entries that are navigable right now (ops sidebar + palette pages). */
export const visibleRoutes: Readable<RouteMeta[]> = derived(routeVisibility, (visibility) =>
  routes.filter(
    (route) => route.group !== "hidden" && (!route.visible || visibility.get(route.path) === true),
  ),
);

// ---------------------------------------------------------------------------
// Keep-alive pages: App.svelte mounts /playground permanently on first visit so
// active streams survive a detour to the console. /help is a clean redirect
// into /playground?tab=docs, but it still warms this same loader first.
// ---------------------------------------------------------------------------

export type KeepAlivePage = "playground";

/**
 * Single-flight wrapper: concurrent calls share one in-flight promise; a
 * rejection clears the slot so the NEXT call retries instead of everyone
 * caching the failure forever.
 */
export function createOnceLoader<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      pending = load().catch((error) => {
        pending = null;
        throw error;
      });
    }
    return pending;
  };
}

const keepAliveLoaders: Record<KeepAlivePage, () => Promise<{ default: Component }>> = {
  playground: () => import("../routes/Playground.svelte"),
};

const onceKeepAliveLoaders: Record<KeepAlivePage, () => Promise<{ default: Component }>> = {
  playground: createOnceLoader(keepAliveLoaders.playground),
};

/**
 * Import a keep-alive page at most once; safe to call on every hover and on
 * every navigation to the page. Rejects only when the import fails - the
 * caller decides how to surface that, and the next call retries.
 */
export function prefetchKeepAlive(page: KeepAlivePage): Promise<{ default: Component }> {
  return onceKeepAliveLoaders[page]();
}