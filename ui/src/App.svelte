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
	import GlobalTopbar from "./components/shell/GlobalTopbar.svelte";
	import MobileTabBar from "./components/shell/MobileTabBar.svelte";
	import { Toaster } from "./components/kit/index.js";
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
	import { removeDeprecatedSidebarKeys } from "./stores/sidebar";
	import { toast } from "./stores/toast";
	import { checkPerformanceEnabled, enableAPIEvents, helpAgentEnabled, models } from "./stores/api";
	import {
		appTitle,
		connectionState,
		initPortalThemeSync,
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

	// Keep-alive pages are represented by AlwaysMountedStub in the router map;
	// their real components live in the always-mounted area below. Every other
	// route lazy-loads through wrap(). "*" stays last.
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

	// The playground is mounted once and stays mounted forever, so streaming
	// chat, speech and realtime sessions survive a detour to the console.
	let PlaygroundComponent = $state<Component | null>(null);

	async function loadKeepAlive(page: KeepAlivePage): Promise<void> {
		try {
			const component = (await prefetchKeepAlive(page)).default;
			if (page === "playground") PlaygroundComponent = component;
		} catch (error) {
			// The import promise was already reset, so navigating to the page
			// again (or hovering its link) retries the import.
			console.error(`Failed to load keep-alive page ${page}:`, error);
		}
	}

	$effect(() => {
		if ($currentRoute === "/playground" && !PlaygroundComponent) void loadKeepAlive("playground");
	});

	// helpagent.disable in the config hides the docs assistant; a bookmarked
	// /help goes home instead of opening an empty mode.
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
	// Native flex viewport shell: banner, 56px topbar and the sidebar/content
	// row are plain flex siblings — no Sidebar.Provider geometry fighting the
	// layout. The banner is fixed at the viewport top; --banner-h carries its
	// measured height (0px when absent) so the column starts below it. Route
	// switches are instantaneous: no fade animation, just a scroll reset.
	let bannerHeight = $state(0);
	let mainEl = $state<HTMLElement | null>(null);
	let mobileSidebarOpen = $state(false);

	let isPlaygroundSpace = $derived(
		$currentRoute === "/playground" || ($helpAgentEnabled && $currentRoute === "/help"),
	);
	let showOpsSidebar = $derived(!isPlaygroundSpace);
	let isKeepAliveRoute = $derived($currentRoute === "/playground");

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
			const saved = takeScroll(location);
			await tick();
			requestAnimationFrame(() => {
				if (!mainEl) return;
				mainEl.scrollTop = saved ?? 0;
			});
		} else if (info.newPath) {
			mainEl?.scrollTo({ top: 0 });
		}
	}

	// --- document.title: "{页面标题} · {appTitle}", "(离线) " when down.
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
			el.setAttribute("data-theme", $themeName);
			el.removeAttribute("data-accent");
		} else {
			el.removeAttribute("data-theme");
			if (theme && $themeName !== "default") el.setAttribute("data-accent", $themeName);
			else el.removeAttribute("data-accent");
		}
	});

	// --- Global keyboard shortcuts -----------------------------------------
	$effect(() => {
		const handleKeydown = (event: KeyboardEvent) => {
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

	function handleOpenPaletteEvent(): void {
		void openPalette();
	}

	onMount(() => {
		removeDeprecatedSidebarKeys();
		const cleanupScreenWidth = initScreenWidth();
		const cleanupSystemTheme = initSystemThemeListener();
		const cleanupPortalTheme = initPortalThemeSync();
		enableAPIEvents(true);
		checkPerformanceEnabled();
		const cleanupHistory = setupRouteHistory();

		const main = mainEl;
		const handleScroll = () => {
			if (main) rememberScroll(get(currentRoute), main.scrollTop);
		};
		main?.addEventListener("scroll", handleScroll, { passive: true });
		window.addEventListener("open-command-palette", handleOpenPaletteEvent);

		return () => {
			cleanupScreenWidth();
			cleanupSystemTheme();
			cleanupPortalTheme();
			enableAPIEvents(false);
			cleanupHistory();
			main?.removeEventListener("scroll", handleScroll);
			window.removeEventListener("open-command-palette", handleOpenPaletteEvent);
		};
	});
</script>

<Tooltip.Provider delayDuration={150}>
	<div
		class="bg-background text-foreground flex h-dvh flex-col overflow-hidden"
		style="--banner-h: {bannerHeight}px; padding-top: var(--banner-h, 0px);"
	>
		<GlobalBanner bind:height={bannerHeight} />

		<GlobalTopbar
			onOpenPalette={() => void togglePalette()}
			mobileNavOpen={mobileSidebarOpen}
			onToggleMobileNav={() => (mobileSidebarOpen = !mobileSidebarOpen)}
		/>

		<div class="flex min-h-0 flex-1 overflow-hidden">
			{#if showOpsSidebar}
				<AppSidebar bind:mobileOpen={mobileSidebarOpen} />
			{/if}

			<main bind:this={mainEl} class="min-w-0 flex-1 overflow-y-auto overscroll-contain pb-16 md:pb-0">
				{#if PlaygroundComponent}
					<div class="h-full" hidden={$currentRoute !== "/playground"}>
						<PlaygroundComponent />
					</div>
				{:else if $currentRoute === "/playground"}
					<RouteLoading />
				{/if}

				<div class="h-full" class:hidden={isKeepAliveRoute}>
					<Router routes={routerRoutes} on:routeLoaded={handleRouteLoaded} />
				</div>
			</main>
		</div>
	</div>

	<MobileTabBar />
	<Toaster />
	{#if Palette}
		<Palette bind:open={paletteOpen} />
	{/if}
</Tooltip.Provider>