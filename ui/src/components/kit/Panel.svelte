<script lang="ts">
	import type { Snippet } from "svelte";
	import { ChevronDown } from "@lucide/svelte";
	import { Card } from "$lib/components/ui/card/index.js";
	import * as Tooltip from "$lib/components/ui/tooltip/index.js";
	import { randomUUID } from "$lib/randomUUID";
	import { cn } from "$lib/utils.js";

	interface Props {
		title?: string;
		description?: string;
		collapsible?: boolean;
		open?: boolean;
		/** Persist `open` under this localStorage key (JSON boolean, like persistent.ts). */
		storageKey?: string;
		/** Body without padding — for tables that want edge-to-edge rows. */
		flush?: boolean;
		/** Tint the header row with the sunken surface token. */
		sunkenHeader?: boolean;
		class?: string;
		actions?: Snippet;
		footer?: Snippet;
		children?: Snippet;
	}

	let {
		title,
		description,
		collapsible = false,
		open = $bindable(true),
		storageKey,
		flush = false,
		sunkenHeader = false,
		class: className,
		actions,
		footer,
		children,
	}: Props = $props();

	const bodyId = `panel-body-${randomUUID()}`;

	// Restore the persisted state once at init; afterwards `open` follows the
	// (optionally bound) prop and the effect below writes changes back.
	// svelte-ignore state_referenced_locally
	if (storageKey) {
		open = loadStored(storageKey);
	}

	function loadStored(key: string): boolean {
		try {
			const saved = localStorage.getItem(key);
			if (saved !== null) {
				const parsed = JSON.parse(saved);
				return typeof parsed === "boolean" ? parsed : true;
			}
		} catch {
			// storage blocked or unparsable: fall back to the default
		}
		return true;
	}

	$effect(() => {
		if (!storageKey) return;
		try {
			localStorage.setItem(storageKey, JSON.stringify(open));
		} catch {
			// storage full or blocked: collapsing just won't persist
		}
	});

	const hasHeader = $derived(Boolean(title || description || actions));
</script>

<Card class={cn("shadow-2xs", className)}>
	{#if hasHeader}
		<div
			class={cn(
				"flex min-h-12 items-center justify-between gap-3 px-4 py-3",
				open && "border-b",
				sunkenHeader && "bg-surface-sunken/30",
			)}
		>
			<div class="min-w-0">
				{#if title}
					<div class="text-sm font-semibold">{title}</div>
				{/if}
				{#if description}
					<div class="text-muted-foreground mt-0.5 text-xs">{description}</div>
				{/if}
			</div>
			<div class="flex shrink-0 items-center gap-1.5">
				{#if actions}
					{@render actions()}
				{/if}
				{#if collapsible}
					<Tooltip.Root>
						<Tooltip.Trigger>
							{#snippet child({ props })}
								<button
									{...props}
									type="button"
									aria-expanded={open}
									aria-controls={bodyId}
									aria-label={open ? "折叠面板" : "展开面板"}
									onclick={() => (open = !open)}
									class="focus-visible:border-ring hover:bg-muted inline-flex size-7 cursor-pointer items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
								>
									<ChevronDown
										class={cn(
											"text-muted-foreground size-4 transition-transform",
											!open && "-rotate-90"
										)}
									/>
								</button>
							{/snippet}
						</Tooltip.Trigger>
						<Tooltip.Content>{open ? "折叠" : "展开"}</Tooltip.Content>
					</Tooltip.Root>
				{/if}
			</div>
		</div>
	{/if}

	<!-- Body and footer stay mounted while collapsed (hidden attr) so table and
	     scroll state survive toggling. -->
	<div id={bodyId} hidden={!open} class={cn(!flush && "p-4")}>
		{@render children?.()}
	</div>
	{#if footer}
		<div hidden={!open} class="border-t px-4 py-3">
			{@render footer()}
		</div>
	{/if}
</Card>
