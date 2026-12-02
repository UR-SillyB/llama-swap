<script lang="ts">
	import { Dialog as SheetPrimitive } from "bits-ui";
	import { cn } from "$lib/utils.js";

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: SheetPrimitive.OverlayProps = $props();
</script>

<SheetPrimitive.Overlay
	bind:ref
	data-slot="sheet-overlay"
	class={cn(
		// Spec 3.8: the mobile sidebar drawer is z-30 and must stay above its
		// scrim (and clickable); the banner at z-40 stays above both. An
		// overlay at z-50 covered the drawer and swallowed its clicks.
		"bg-black/10 supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-[25]",
		className
	)}
	{...restProps}
/>
