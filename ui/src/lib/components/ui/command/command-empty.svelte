<script lang="ts">
	import { Command as CommandPrimitive } from "bits-ui";
	import type { Snippet } from "svelte";
	import { cn } from "$lib/utils.js";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: CommandPrimitive.EmptyProps & { children?: Snippet } = $props();
</script>

<CommandPrimitive.Empty
	bind:ref
	data-slot="command-empty"
	class={cn("text-muted-foreground py-8 text-center text-sm", className)}
	{...restProps}
>
	{@render children?.()}
</CommandPrimitive.Empty>
