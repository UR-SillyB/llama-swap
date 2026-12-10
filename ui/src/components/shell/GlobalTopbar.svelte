<script lang="ts">
	import { FileText, Home, Image, Menu, MessageSquare, Monitor, Moon, Search, Server, Sun } from "@lucide/svelte";
	import * as Select from "$lib/components/ui/select/index.js";
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { cn } from "$lib/utils.js";
	import { apps } from "$lib/apps.js";
	import GpuCapsule from "./GpuCapsule.svelte";
	import { activeProfile, helpAgentEnabled, pendingProfileSwitch, profiles, setActiveProfile } from "../../stores/api";
	import { currentRoute } from "../../stores/route";
	import { appTitle, themeMode, toggleTheme } from "../../stores/theme";
	import { toast } from "../../stores/toast.js";

	interface Props {
		/** Opens the command palette (App.svelte owns the lazy component). */
		onOpenPalette: () => void;
		/** Mobile ops-sidebar drawer state (App.svelte owns it). */
		mobileNavOpen?: boolean;
		/** Toggles the mobile ops-sidebar drawer. */
		onToggleMobileNav?: () => void;
	}

	let { onOpenPalette, mobileNavOpen = false, onToggleMobileNav }: Props = $props();

	const isApple =
		typeof navigator !== "undefined" && /Mac|iP(hone|ad|od)/.test(navigator.userAgent ?? "");
	const searchShortcut = isApple ? "⌘K" : "Ctrl+K";

	const studio = apps.find((app) => app.id === "image-gateway")!;
	const mineru = apps.find((app) => app.id === "mineru")!;

	const noProfileValue = "__none__";
	const modeLabels: Record<string, string> = {
		system: "跟随系统",
		light: "浅色",
		dark: "深色",
	};
	let modeLabel = $derived(modeLabels[$themeMode] ?? $themeMode);

	let isPlaygroundSpace = $derived(
		$currentRoute === "/playground" || ($helpAgentEnabled && $currentRoute === "/help"),
	);
	let isConsoleSpace = $derived(!isPlaygroundSpace);

	// The five spaces of the unified workbench. Both playground and console
	// highlights are live: 对话与语音 while a playground route is open,
	// 运维控制台 everywhere else in the app.
	const spaces = $derived([
		{ label: "首页", href: "../", icon: Home, active: false },
		{ label: "对话与语音", href: "#/playground", icon: MessageSquare, active: isPlaygroundSpace },
		{ label: "图像与视频", href: studio.href, icon: Image, active: false },
		{ label: "文档解析", href: mineru.href, icon: FileText, active: false },
		{ label: "运维控制台", href: "#/", icon: Server, active: isConsoleSpace },
	]);

	async function handleProfileChange(value: string): Promise<void> {
		try {
			await setActiveProfile(value === noProfileValue ? null : value);
		} catch (error) {
			toast.error(`切换配置方案失败: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
</script>

<header
	class="bg-card/90 border-border relative z-40 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-3 shadow-2xs backdrop-blur-md sm:px-5"
>
	<div class="flex min-w-0 items-center gap-1.5">
		{#if isConsoleSpace}
			<button
				type="button"
				aria-label="打开导航菜单"
				aria-expanded={mobileNavOpen}
				onclick={onToggleMobileNav}
				class="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 -ml-1 inline-flex size-8 shrink-0 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 md:hidden"
			>
				<Menu class="size-[18px]" aria-hidden="true" />
			</button>
		{/if}

		<a
			href="../"
			class="focus-visible:ring-ring/50 flex min-w-0 shrink-0 items-center gap-2 rounded-md px-1 py-1 outline-none focus-visible:ring-2"
			title="返回总门户"
		>
			<img src="./favicon.svg" alt="" class="size-6 shrink-0 rounded-md" />
			<span class="max-w-28 truncate text-[15px] font-semibold tracking-tight sm:max-w-none">{$appTitle}</span>
			<span
				class="bg-muted text-muted-foreground hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium xl:inline-flex"
			>
				统一工作台
			</span>
		</a>
	</div>

	<nav class="hidden h-full items-center gap-1 md:flex" aria-label="主要空间">
		{#each spaces as space (space.label)}
			{@const Icon = space.icon}
			<a
				href={space.href}
				aria-current={space.active ? "page" : undefined}
				class={cn(
					"text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 relative inline-flex h-full items-center gap-1.5 px-3 text-[13px] font-medium outline-none transition-colors duration-150 focus-visible:ring-2",
					space.active && "text-primary font-semibold",
				)}
			>
				<Icon class="size-4" aria-hidden="true" />
				{space.label}
				{#if space.active}
					<span class="bg-primary absolute inset-x-2.5 bottom-0 h-[2px] rounded-t-full"></span>
				{/if}
			</a>
		{/each}
	</nav>

	<div class="flex min-w-0 items-center gap-2">
		{#if $profiles.length > 0}
			<div class="hidden items-center md:flex">
				<Select.Root
					type="single"
					value={$activeProfile ?? noProfileValue}
					onValueChange={(value) => value && void handleProfileChange(value)}
				>
					<Select.Trigger
						class="h-8 w-32 text-xs"
						aria-label="当前配置方案"
						disabled={$pendingProfileSwitch !== undefined}
					>
						{$activeProfile ?? "无"}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value={noProfileValue}>无</Select.Item>
						{#each $profiles as profile (profile.id)}
							<Select.Item value={profile.id}>{profile.id}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
		{/if}

		<button
			type="button"
			aria-label="搜索空间、页面、模型和操作"
			onclick={onOpenPalette}
			class="border-border bg-surface-sunken text-muted-foreground hover:border-border-strong hover:text-foreground focus-visible:ring-ring/50 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs outline-none transition-colors focus-visible:ring-2"
		>
			<Search class="size-3.5" aria-hidden="true" />
			<span class="hidden lg:inline">搜索功能或模型…</span>
			<kbd class="bg-card border-border rounded border px-1.5 py-0.5 font-mono text-[10.5px]">{searchShortcut}</kbd>
		</button>

		<GpuCapsule />

		<Tooltip.Root>
			<Tooltip.Trigger>
				{#snippet child({ props })}
					<button
						{...props}
						type="button"
						aria-label={`切换主题模式（当前：${modeLabel}）`}
						onclick={toggleTheme}
						class="border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border outline-none transition-colors focus-visible:ring-2"
					>
						{#if $themeMode === "system"}
							<Monitor class="size-4" aria-hidden="true" />
						{:else if $themeMode === "light"}
							<Sun class="size-4" aria-hidden="true" />
						{:else}
							<Moon class="size-4" aria-hidden="true" />
						{/if}
					</button>
				{/snippet}
			</Tooltip.Trigger>
			<Tooltip.Content>{modeLabel}</Tooltip.Content>
		</Tooltip.Root>
	</div>
</header>