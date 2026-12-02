<script lang="ts">
import { onMount, tick } from "svelte";
import type { Component, ComponentType, SvelteComponent } from "svelte";
import Router, { replace } from "svelte-spa-router";
import { wrap } from "svelte-spa-router/wrap";
import type { RouteLoadedEvent, WrappedComponent } from "svelte-spa-router";
import { get } from "svelte/store";
	import AppSidebar from "./components/AppSidebar.svelte";
	import RouteLoadingImpl from "./components/RouteLoading.svelte";
	import AlwaysMountedStub from "./routes/AlwaysMountedStub.svelte";
	import NotFound from "./routes/NotFound.svelte";
	import GlobalBanner from "./components/shell/GlobalBanner.svelte";
	import Topbar from "./components/shell/Topbar.svelte";
	import { Toaster } from "./components/kit/index.js";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { prefetchKeepAlive, routeTitleFor, routes as routeRegistry, type KeepAlivePage } from "./lib/routes.js";
	import { isComposingKey } from "./lib/ime";
	import {
		currentRoute,
		noteRouteLoaded,
		recordModelVisit,
		rememberScroll,
		setupRouteHistory,
		takeScroll,
	} from "./stores/route";
	import { removeDeprecatedSidebarKeys, sidebarOpen, sidebarWidth } from "./stores/sidebar";
	import { toast } from "./stores/toast";
	import {
		checkPerformanceEnabled,
		enableAPIEvents,
		helpAgentEnabled,
		models,
	} from "./stores/api";
	import {
		appTitle,
		connectionState,
		initScreenWidth,
		initSystemThemeListener,
		isDarkMode,
		themeName,
		themes,
	} from "./stores/theme";

	// svelte-spa-router's types predate Svelte 5 (loadingComponent wants the
	// old class-component ComponentType); the cast is safe since Router.svelte
	// just instantiates whatever component object it's given.
	const RouteLoading = RouteLoadingImpl as unknown as ComponentType<SvelteComponent>;

	// The router map is built from the registry (5.1): lazy chunks via wrap for
	// entries with `load`, AlwaysMountedStub for the keep-alive pages (their
	// real components live in the always-mounted areas below), NotFound for
	// anything unmatched. /dev/kit arrives through the registry in DEV only.
	const routerRoutes: Record<string, WrappedComponent | Component> = {};
	for (const route of routeRegistry) {
		if (route.keepAlive) {
			routerRoutes[route.path] = AlwaysMountedStub;
		} else if (route.path === "*") {
			routerRoutes[route.path] = NotFound;
		} else if (route.load) {
			routerRoutes[route.path] = wrap({ asyncComponent: route.load, loadingComponent: RouteLoading });
		}
	}

	// --- Keep-alive pages, loaded on demand (8.2 item 1) -------------------
	// Playground and Help mount once and stay mounted forever (a streaming
	// chat survives a detour to the logs). The imports start on first visit or
	// on sidebar hover (prefetchKeepAlive), never at app start.
	let PlaygroundComponent = $state<Component | null>(null);
	let HelpComponent = $state<Component | null>(null);

	async function loadKeepAlive(page: KeepAlivePage): Promise<void> {
		try {
			const component = (await prefetchKeepAlive(page)).default;
			if (page === "playground") PlaygroundComponent = component;
			else HelpComponent = component;
		} catch (error) {
			// The import promise was already reset, so navigating to the page
			// again (or hovering its sidebar link) retries the import.
			console.error(`Failed to load keep-alive page ${page}:`, error);
		}
	}

	$effect(() => {
		if ($currentRoute === "/playground" && !PlaygroundComponent) void loadKeepAlive("playground");
	});

	$effect(() => {
		if ($currentRoute === "/help" && !HelpComponent && $helpAgentEnabled) void loadKeepAlive("help");
	});

	// helpagent.disable in the config hides Help; a bookmarked /help goes home.
	$effect(() => {
		if (!$helpAgentEnabled && $currentRoute === "/help") {
			replace("/");
			toast.info("帮助已在配置中关闭");
		}
	});

	// --- Command palette: lazily imported on first open --------------------
	let paletteOpen = $state(false);
	let Palette = $state<Component | null>(null);
	let paletteImport: Promise<void> | null = null;

	async function openPalette(): Promise<void> {
		if (!Palette) {
			if (!paletteImport) {
				paletteImport = import("./components/shell/CommandPalette.svelte").then((m) => {
					Palette = m.default;
				});
			}
			try {
				await paletteImport;
			} catch (error) {
				console.error("Failed to load command palette:", error);
				paletteImport = null;
				return;
			}
		}
		paletteOpen = true;
	}

	async function togglePalette(): Promise<void> {
		if (paletteOpen) {
			paletteOpen = false;
			return;
		}
		await openPalette();
	}

	// --- Shell layout -------------------------------------------------------
	// The banner pushes the whole layout down through --banner-h; its height
	// is measured (never hard-coded) and 0px when absent.
	let bannerHeight = $state(0);
	let mainEl = $state<HTMLElement | null>(null);
	let routedEl = $state<HTMLElement | null>(null);

	let isKeepAliveRoute = $derived(
		$currentRoute === "/playground" || ($helpAgentEnabled && $currentRoute === "/help"),
	);

	function prefersReducedMotion(): boolean {
		return (
			typeof window !== "undefined" &&
			typeof window.matchMedia === "function" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches
		);
	}

	// 120ms fade-in on the routed container only (no slide), per 3.8.
	function playRouteFade(): void {
		if (!routedEl || prefersReducedMotion()) return;
		routedEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
	}

	async function handleRouteLoaded(event: RouteLoadedEvent): Promise<void> {
		const detail = event.detail;
		const location = detail.location ?? (typeof detail.route === "string" ? detail.route : "/");
		const query = detail.querystring ?? "";
		const info = noteRouteLoaded(location, query);

		// Model detail visits feed the sidebar's recent-models list.
		if (location.startsWith("/models/")) {
			try {
				const id = decodeURIComponent(location.slice("/models/".length));
				if (id) recordModelVisit(id);
			} catch {
				// Malformed escape sequence in the URL; nothing to record.
			}
		}

		if (info.historyTraversal) {
			// Grab the saved offset immediately - a scroll event fired by the
			// shorter interim DOM could otherwise overwrite it before we apply.
			const saved = takeScroll(location);
			await tick();
			requestAnimationFrame(() => {
				if (!mainEl) return;
				mainEl.scrollTop = saved ?? 0;
			});
		} else if (info.newPath) {
			// Fresh navigation: top of the new page. Query-only replaces and
			// pushes keep the scroll position untouched.
			mainEl?.scrollTo({ top: 0 });
			playRouteFade();
		}
	}

	// --- document.title: "{页面标题} · {appTitle}", "(离线) " when the SSE
	// stream is down; no emoji in the title (5.4).
	$effect(() => {
		const location = $currentRoute;
		let modelName: string | undefined;
		if (location.startsWith("/models/")) {
			try {
				const id = decodeURIComponent(location.slice("/models/".length));
				modelName = $models.find((m) => m.id === id)?.name || id || undefined;
			} catch {
				modelName = undefined;
			}
		}
		let title = routeTitleFor(location, modelName);
		if ($connectionState === "disconnected") title = `(离线) ${title}`;
		document.title = `${title} · ${$appTitle}`;
	});

	$effect(() => {
		document.documentElement.classList.toggle("dark", $isDarkMode);
	});

	$effect(() => {
		const el = document.documentElement;
		const theme = themes.find((t) => t.value === $themeName);
		if (theme?.kind === "classic") {
			// Classic themes scope their full palettes with data-theme.
			el.setAttribute("data-theme", $themeName);
			el.removeAttribute("data-accent");
		} else {
			// Accent themes only re-tint the brand tokens via data-accent;
			// "default" (and any unknown stored name) carries no attribute at all.
			el.removeAttribute("data-theme");
			if (theme && $themeName !== "default") el.setAttribute("data-accent", $themeName);
			else el.removeAttribute("data-accent");
		}
	});

	// --- Global keyboard shortcuts (5.6) -----------------------------------
	$effect(() => {
		const handleKeydown = (event: KeyboardEvent) => {
			// Ignore anything happening inside an IME composition session.
			if (isComposingKey(event)) return;
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				void togglePalette();
				return;
			}
			if (event.key === "/" && !paletteOpen) {
				const target = event.target as HTMLElement | null;
				const tag = target?.tagName;
				const inEditable =
					tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable === true;
				if (inEditable) return;
				// Never steal "/" while a dialog (palette included) is open.
				if (document.querySelector("[role='dialog']")) return;
				const pageSearch = document.querySelector<HTMLElement>("[data-page-search]");
				if (pageSearch) {
					event.preventDefault();
					pageSearch.focus();
				}
			}
		};
		window.addEventListener("keydown", handleKeydown);
		return () => window.removeEventListener("keydown", handleKeydown);
	});

	// NotFound (and anything else) can open the palette through this event.
	function handleOpenPaletteEvent(): void {
		void openPalette();
	}

	onMount(() => {
		// Appendix B: the old sidebar model-tree keys are obsolete.
		removeDeprecatedSidebarKeys();
		const cleanupScreenWidth = initScreenWidth();
		const cleanupSystemTheme = initSystemThemeListener();
		enableAPIEvents(true);
		checkPerformanceEnabled();
		const cleanupHistory = setupRouteHistory();

		// Scroll memory for back/forward restore, keyed by pathname.
		const main = mainEl;
		const handleScroll = () => {
			if (main) rememberScroll(get(currentRoute), main.scrollTop);
		};
		main?.addEventListener("scroll", handleScroll, { passive: true });

		window.addEventListener("open-command-palette", handleOpenPaletteEvent);

		return () => {
			cleanupScreenWidth();
			cleanupSystemTheme();
			enableAPIEvents(false);
			cleanupHistory();
			main?.removeEventListener("scroll", handleScroll);
			window.removeEventListener("open-command-palette", handleOpenPaletteEvent);
		};
	});
</script>

<GlobalBanner bind:height={bannerHeight} />
<Sidebar.Provider
	class="pt-(--banner-h)"
	style="--banner-h: {bannerHeight}px;"
	open={$sidebarOpen}
	onOpenChange={(v) => sidebarOpen.set(v)}
	width={$sidebarWidth}
	onWidthChange={(w) => sidebarWidth.set(w)}
>
	<AppSidebar />
	<Sidebar.Inset class="h-[calc(100vh-var(--banner-h))] min-w-0 overflow-hidden">
		<Topbar onOpenPalette={() => void togglePalette()} />

		<!-- No padding here: PageContainer owns the page padding now (4.2). -->
		<main bind:this={mainEl} class="min-h-0 flex-1 overflow-auto">
			{#if PlaygroundComponent}
				<div class="h-full" hidden={$currentRoute !== "/playground"}>
					<PlaygroundComponent />
				</div>
			{:else if $currentRoute === "/playground"}
				<RouteLoading />
			{/if}

			{#if $helpAgentEnabled && HelpComponent}
				<div class="h-full" hidden={$currentRoute !== "/help"}>
					<HelpComponent />
				</div>
			{:else if $helpAgentEnabled && $currentRoute === "/help"}
				<RouteLoading />
			{/if}

			<div class="h-full" class:hidden={isKeepAliveRoute} bind:this={routedEl}>
				<Router routes={routerRoutes} on:routeLoaded={handleRouteLoaded} />
			</div>
		</main>
	</Sidebar.Inset>
</Sidebar.Provider>

<!-- The Toaster sits outside Sidebar.Provider, whose Tooltip.Provider does not
     reach it; its close button is a tooltip trigger and needs its own. -->
<Tooltip.Provider delayDuration={0}>
	<Toaster />
</Tooltip.Provider>
{#if Palette}
	<Palette bind:open={paletteOpen} />
{/if}
