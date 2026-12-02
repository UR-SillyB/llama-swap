// Route registry (ui-redesign 5.1): the single source of truth for the
// sidebar, breadcrumbs, the command palette, document.title and the 404 page.
// Pages are added here once; App.svelte, AppSidebar.svelte, Breadcrumbs.svelte
// and CommandPalette.svelte all read from this module.
//
// LINK CONVENTION (pages must follow, see ui-redesign 5.5):
//   - In-app links are `<a href="/models" use:link>` - a router-style path
//     WITHOUT the leading "#". The `link` action turns it into "#/models".
//   - Anything that renders a plain anchor without `use:link` - including kit
//     `Button href="..."` and the shadcn components - must use the hash form
//     `href="#/models"`.
//   - Programmatic navigation uses `push("/models?x=1")` from
//     svelte-spa-router, or `setQuery()` (lib/urlState.ts) for same-page state.
//   - External links get `target="_blank" rel="noopener noreferrer"` and an
//     ArrowUpRight icon.
import { derived } from "svelte/store";
import type { Readable } from "svelte/store";
import type { Component } from "svelte";
import {
	Activity,
	Boxes,
	Cat,
	CircleQuestionMark,
	Cpu,
	FerrisWheel,
	Gauge,
	ScrollText,
	Settings,
} from "@lucide/svelte";
import { helpAgentEnabled, performanceEnabled, tailcatStatus } from "../stores/api";

export type RouteLayout = "dashboard" | "detail" | "workbench" | "form";
export type NavGroup = "workspace" | "ops" | "footer" | "hidden";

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
	/** Loaded on first visit and then kept mounted forever (/playground, /help). */
	keepAlive?: boolean;
	/** Conditional display, e.g. performanceEnabled. */
	visible?: Readable<boolean>;
	/** Extra search terms for the command palette. */
	keywords?: string[];
	/** Lazy loader for the route chunk; keep-alive pages have none (App.svelte mounts them). */
	load?: () => Promise<{ default: Component }>;
}

// Conditional-display stores. tailcatEnabled is a thin derived so the
// registry depends on state shapes, not on consumer logic.
const tailcatEnabled = derived(tailcatStatus, ($status) => $status.enabled);

export const routes: RouteMeta[] = [
	{
		path: "/",
		title: "请求活动",
		group: "hidden",
		layout: "dashboard",
		// "/" is an alias of the activity page: same chunk, no separate entry.
		load: () => import("../routes/Activity.svelte"),
	},
	{
		path: "/activity",
		title: "请求活动",
		icon: Activity,
		group: "workspace",
		layout: "dashboard",
		load: () => import("../routes/Activity.svelte"),
		keywords: ["requests", "activity", "抓包", "请求"],
	},
	{
		path: "/models",
		title: "模型",
		icon: Boxes,
		group: "workspace",
		layout: "dashboard",
		load: () => import("../routes/ModelsDash.svelte"),
		keywords: ["models", "模型管理", "加载"],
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
		path: "/playground",
		title: "在线测试",
		icon: FerrisWheel,
		group: "workspace",
		layout: "workbench",
		keepAlive: true,
		keywords: ["playground", "chat", "对话", "测试"],
	},
	{
		path: "/tailcat",
		title: "Tailcat 组网",
		icon: Cat,
		group: "workspace",
		layout: "dashboard",
		visible: tailcatEnabled,
		load: () => import("../routes/Tailcat.svelte"),
		keywords: ["tailcat", "peers", "节点", "组网"],
	},
	{
		path: "/logs",
		title: "运行日志",
		icon: ScrollText,
		group: "ops",
		layout: "workbench",
		load: () => import("../routes/LogViewer.svelte"),
		keywords: ["logs", "日志", "proxy", "upstream"],
	},
	{
		path: "/performance",
		title: "性能监控",
		icon: Gauge,
		group: "ops",
		layout: "dashboard",
		visible: performanceEnabled,
		load: () => import("../routes/Performance.svelte"),
		keywords: ["performance", "gpu", "性能", "监控"],
	},
	{
		path: "/hardware",
		title: "硬件体检",
		icon: Cpu,
		group: "ops",
		layout: "dashboard",
		load: () => import("../routes/Hardware.svelte"),
		keywords: ["hardware", "doctor", "硬件", "体检", "benchmark"],
	},
	{
		path: "/help",
		title: "帮助",
		icon: CircleQuestionMark,
		group: "footer",
		layout: "workbench",
		keepAlive: true,
		visible: helpAgentEnabled,
		keywords: ["help", "docs", "文档", "助手"],
	},
	{
		path: "/settings",
		title: "设置",
		icon: Settings,
		group: "footer",
		layout: "form",
		load: () => import("../routes/Settings.svelte"),
		keywords: ["settings", "配置", "主题"],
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

// ---------------------------------------------------------------------------
// Conditional display: one derived map so the sidebar and the command palette
// can react to `visible` stores (Tailcat enabled, performance enabled, help
// agent enabled) with a single subscription each.
// ---------------------------------------------------------------------------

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

/** Registry entries that are navigable right now (group not hidden + visible). */
export const visibleRoutes: Readable<RouteMeta[]> = derived(routeVisibility, (visibility) =>
	routes.filter((route) => route.group !== "hidden" && (!route.visible || visibility.get(route.path) === true)),
);

// ---------------------------------------------------------------------------
// Keep-alive pages (/playground, /help): App.svelte mounts them permanently on
// first visit. The loaders here are shared so hover prefetch (sidebar
// onpointerenter) and the actual navigation use the same in-flight import;
// a failed import is forgotten so the next navigation/hover retries.
// ---------------------------------------------------------------------------

export type KeepAlivePage = "playground" | "help";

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
	help: () => import("../routes/Help.svelte"),
};

const onceKeepAliveLoaders: Record<KeepAlivePage, () => Promise<{ default: Component }>> = {
	playground: createOnceLoader(keepAliveLoaders.playground),
	help: createOnceLoader(keepAliveLoaders.help),
};

/**
 * Import a keep-alive page at most once; safe to call on every hover and on
 * every navigation to the page. Rejects only when the import fails - the
 * caller decides how to surface that, and the next call retries.
 */
export function prefetchKeepAlive(page: KeepAlivePage): Promise<{ default: Component }> {
	return onceKeepAliveLoaders[page]();
}
