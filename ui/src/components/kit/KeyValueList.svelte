<script lang="ts" module>
	export interface KeyValueItem {
		label: string;
		value: string | import("svelte").Snippet;
		mono?: boolean;
		/** When given, renders a CopyButton for this text next to the value. */
		copy?: string;
	}
</script>

<script lang="ts">
	import { cn } from "$lib/utils.js";
	import CopyButton from "./CopyButton.svelte";

	interface Props {
		items: KeyValueItem[];
		columns?: 1 | 2;
		class?: string;
	}

	let { items, columns = 1, class: className }: Props = $props();
</script>

<dl
	class={cn(
		columns === 2 ? "grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2" : "grid grid-cols-1 gap-x-6 gap-y-3",
		className
	)}
>
	{#each items as item, i (i)}
		<div class="min-w-0">
			<dt class="text-muted-foreground text-xs">{item.label}</dt>
			<dd
				class={cn(
					"text-sm break-all [&_svg]:size-3.5 flex items-center gap-1",
					item.mono && "font-mono"
				)}
			>
				<span class="min-w-0">
					{#if typeof item.value === "string"}
						{item.value}
					{:else}
						{@render item.value()}
					{/if}
				</span>
				{#if item.copy !== undefined}
					<CopyButton text={item.copy} size="icon-xs" />
				{/if}
			</dd>
		</div>
	{/each}
</dl>
