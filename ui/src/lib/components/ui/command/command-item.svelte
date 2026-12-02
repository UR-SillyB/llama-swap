<script lang="ts">
	import { Command as CommandPrimitive } from "bits-ui";
	import { cn, type WithoutChild } from "$lib/utils.js";

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithoutChild<CommandPrimitive.ItemProps> = $props();
</script>

<CommandPrimitive.Item
	bind:ref
	data-slot="command-item"
	class={cn(
		"data-selected:bg-accent data-selected:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 relative flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm select-none",
		className
	)}
	{...restProps}
>
	{@render children?.()}
</CommandPrimitive.Item>
