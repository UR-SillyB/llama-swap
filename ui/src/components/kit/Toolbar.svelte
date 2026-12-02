<script lang="ts">
	import type { Snippet } from "svelte";
	import { cn } from "$lib/utils.js";

	interface Props {
		class?: string;
		start?: Snippet;
		end?: Snippet;
	}

	let { class: className, start, end }: Props = $props();
</script>

<div class={cn("flex flex-wrap items-center gap-2", className)}>
	{#if start}
		<div class="flex flex-wrap items-center gap-2">
			{@render start()}
		</div>
	{/if}
	{#if end}
		<!-- ml-auto keeps end on the same row when it fits, wraps below otherwise. -->
		<div class="ml-auto flex flex-wrap items-center gap-2">
			{@render end()}
		</div>
	{/if}
</div>
