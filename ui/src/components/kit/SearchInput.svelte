<script lang="ts">
	import { Search, X } from "@lucide/svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { cn } from "$lib/utils.js";

	interface Props {
		value?: string;
		placeholder?: string;
		/** Silence before the bound value updates. */
		debounceMs?: number;
		/** Accessible name for the input. */
		label?: string;
		class?: string;
		autofocus?: boolean;
		/**
		 * Marks this as the page's main search box so the shell's "/" shortcut
		 * (see CommandPalette) can focus it.
		 */
		pageSearch?: boolean;
	}

	let {
		value = $bindable(""),
		placeholder,
		debounceMs = 150,
		label = "搜索",
		class: className,
		autofocus = false,
		pageSearch = false,
	}: Props = $props();

	let inputEl = $state<HTMLInputElement | null>(null);
	let draft = $state(value);
	let timer: ReturnType<typeof setTimeout> | null = null;

	// Follow the bound value when it changes from the outside.
	$effect(() => {
		draft = value;
	});

	$effect(() => {
		if (autofocus) inputEl?.focus();
	});

	// Never leave a debounce timer behind after unmount.
	$effect(() => {
		return () => {
			if (timer !== null) clearTimeout(timer);
		};
	});

	function schedule(): void {
		if (timer !== null) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			value = draft;
		}, debounceMs);
	}

	/** Flush the draft into the bound value immediately (Enter / blur). */
	function flush(): void {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
		if (draft !== value) value = draft;
	}

	function handleClear(): void {
		draft = "";
		flush();
		inputEl?.focus();
	}

	export function focus(): void {
		inputEl?.focus();
	}
</script>

<div class={cn("relative w-full", className)}>
	<Search
		class="text-subtle-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
		aria-hidden="true"
	/>
	<Input
		bind:ref={inputEl}
		bind:value={draft}
		{placeholder}
		aria-label={label}
		data-page-search={pageSearch ? "" : undefined}
		class="pr-8 pl-8"
		oninput={schedule}
		onblur={flush}
		onkeydown={(e) => {
			if (e.key === "Enter") flush();
		}}
	/>
	{#if draft}
		<div class="absolute top-1/2 right-1 -translate-y-1/2">
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="ghost"
							size="icon-xs"
							aria-label="清除搜索"
							onclick={handleClear}
						>
							<X class="size-3.5" />
						</Button>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Content>清除</Tooltip.Content>
			</Tooltip.Root>
		</div>
	{/if}
</div>
