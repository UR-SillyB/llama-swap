<script lang="ts">
	import type { Component } from "svelte";
	import { ToggleGroup, ToggleGroupItem } from "$lib/components/ui/toggle-group/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { cn } from "$lib/utils.js";

	interface SegmentedOption {
		value: string;
		label?: string;
		icon?: Component;
		disabled?: boolean;
		title?: string;
	}

	interface LegacySegmentedItem {
		label: string;
		value?: unknown;
	}

	interface Props {
		options?: SegmentedOption[];
		value?: string;
		size?: "sm" | "md";
		ariaLabel?: string;
		class?: string;
		items?: readonly LegacySegmentedItem[];
		selected?: number;
		onSelect?: (index: number) => void;
		label?: string;
	}

	let {
		options,
		value = $bindable(""),
		size = "md",
		ariaLabel,
		class: className,
		items,
		selected = 0,
		onSelect,
		label,
	}: Props = $props();

	// Mirror of the bound value; keeps the last known selection so a click on
	// the active option can re-set it instead of leaving nothing selected.
	let current = $state(value);

	$effect(() => {
		current = value;
	});

	function handleValueChange(next: string): void {
		const v = next === "" ? current : next;
		current = v;
		value = v;
	}
</script>

{#if items}
	<div class="flex items-center gap-1">
		{#if label}
			<span class="text-muted-foreground mr-1 text-xs">{label}</span>
		{/if}
		{#each items as item, i (i)}
			<Button variant={selected === i ? "default" : "outline"} size="sm" aria-pressed={selected === i} onclick={() => onSelect?.(i)}>
				{item.label}
			</Button>
		{/each}
	</div>
{:else if options}
	<ToggleGroup
		type="single"
		rovingFocus={true}
		value={value}
		onValueChange={handleValueChange}
		aria-label={ariaLabel}
		class={cn("bg-muted inline-flex items-center gap-0.5 rounded-lg p-0.5", className)}
	>
		{#each options as option (option.value)}
			<ToggleGroupItem
				value={option.value}
				disabled={option.disabled}
				title={option.title}
				class={cn(
					"min-w-0 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-xs",
					size === "sm" ? "h-6" : "h-7"
				)}
			>
				{#if option.icon}
					{@const Icon = option.icon}
					<Icon class="size-3.5" />
				{/if}
				{option.label ?? option.value}
			</ToggleGroupItem>
		{/each}
	</ToggleGroup>
{/if}
