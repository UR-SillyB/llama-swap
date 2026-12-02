<script lang="ts">
	import { Command as CommandPrimitive } from "bits-ui";
	import SearchIcon from "@lucide/svelte/icons/search";
	import { cn, type WithoutChildrenOrChild } from "$lib/utils.js";

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<CommandPrimitive.InputProps> = $props();
</script>

<div data-slot="command-input-wrapper" class="flex h-12 items-center gap-2 border-b px-3">
	<SearchIcon class="size-4 shrink-0 opacity-50" aria-hidden="true" />
	<CommandPrimitive.Input
		bind:ref
		data-slot="command-input"
		class={cn(
			"placeholder:text-placeholder flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50",
			className
		)}
		{...restProps}
	/>
</div>
