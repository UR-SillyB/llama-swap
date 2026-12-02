<script lang="ts">
	import { modelStatus } from "$lib/status";
	import type { Model } from "$lib/types";
	import StatusBadge from "./StatusBadge.svelte";

	interface Props {
		model: Model;
		size?: "sm" | "md";
		class?: string;
	}

	let { model, size = "md", class: className }: Props = $props();

	const status = $derived(modelStatus(model));
</script>

<StatusBadge tone={status.tone} {size} dot class={className}>
	{status.label}
</StatusBadge>
