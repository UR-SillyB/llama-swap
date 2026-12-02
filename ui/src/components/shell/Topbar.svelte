<script lang="ts">
	import { Monitor, Moon, Search, Sun } from "@lucide/svelte";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import * as Select from "$lib/components/ui/select/index.js";
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import Breadcrumbs from "./Breadcrumbs.svelte";
	import ConnectionStatus from "../ConnectionStatus.svelte";
	import { activeProfile, pendingProfileSwitch, profiles, setActiveProfile } from "../../stores/api";
	import { themeMode, toggleTheme } from "../../stores/theme";
	import { toast } from "../../stores/toast.js";

	interface Props {
		/** Opens the command palette (App.svelte owns the lazy component). */
		onOpenPalette: () => void;
	}

	let { onOpenPalette }: Props = $props();

	// The palette shortcut label follows the platform: ⌘K on Apple, Ctrl+K elsewhere.
	const isApple =
		typeof navigator !== "undefined" && /Mac|iP(hone|ad|od)/.test(navigator.userAgent ?? "");
	const searchShortcut = isApple ? "⌘K" : "Ctrl+K";

	const noProfileValue = "__none__";
	const modeLabels: Record<string, string> = {
		system: "跟随系统",
		light: "浅色",
		dark: "深色",
	};
	let modeLabel = $derived(modeLabels[$themeMode] ?? $themeMode);

	async function handleProfileChange(value: string): Promise<void> {
		try {
			await setActiveProfile(value === noProfileValue ? null : value);
		} catch (error) {
			toast.error(`切换配置方案失败: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
</script>

<header
	class="bg-background/90 sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b px-4 backdrop-blur"
>
	<!-- Sidebar toggle (shadcn trigger carries its own sr-only text). -->
	<Sidebar.Trigger class="-ml-1" />

	<Breadcrumbs />

	<div class="ml-auto flex items-center gap-2">
		<Button
			variant="outline"
			size="sm"
			aria-label="搜索"
			onclick={onOpenPalette}
			class="text-muted-foreground gap-1.5"
		>
			<Search class="size-4" aria-hidden="true" />
			<span class="hidden md:inline">搜索 {searchShortcut}</span>
		</Button>

		{#if $profiles.length > 0}
			<div class="flex items-center gap-2">
				<span class="text-muted-foreground hidden text-xs sm:inline">配置方案</span>
				<Select.Root
					type="single"
					value={$activeProfile ?? noProfileValue}
					onValueChange={(value) => value && void handleProfileChange(value)}
				>
					<Select.Trigger
						class="h-8 w-40 text-xs"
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

		<ConnectionStatus showLabel={true} />

		<!-- Theme-mode toggle: icon-only, cycles 浅色 → 深色 → 跟随系统. -->
		<Tooltip.Root>
			<Tooltip.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="ghost"
						size="icon-sm"
						aria-label={`切换主题模式（当前：${modeLabel}）`}
						onclick={toggleTheme}
					>
						{#if $themeMode === "system"}
							<Monitor class="size-4" aria-hidden="true" />
						{:else if $themeMode === "light"}
							<Sun class="size-4" aria-hidden="true" />
						{:else}
							<Moon class="size-4" aria-hidden="true" />
						{/if}
					</Button>
				{/snippet}
			</Tooltip.Trigger>
			<Tooltip.Content>{modeLabel}</Tooltip.Content>
		</Tooltip.Root>
	</div>
</header>
