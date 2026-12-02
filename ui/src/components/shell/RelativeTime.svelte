<script lang="ts">
	import { formatRelativeTime, formatAbsoluteTime } from "$lib/format.js";
	import { cn } from "$lib/utils.js";
	import { now1s } from "../../stores/clock";

	interface Props {
		/** Timestamp in any common shape: unix ms, ISO string or Date. */
		ts: number | string | Date;
		class?: string;
	}

	let { ts, class: className }: Props = $props();

	let ms = $derived(ts instanceof Date ? ts.getTime() : typeof ts === "number" ? ts : Date.parse(ts));
	let valid = $derived(Number.isFinite(ms));

	// Reads $now1s so the label re-renders once per second on the shared
	// clock instead of running its own timer; formatRelativeTime is Chinese.
	let label = $derived.by(() => {
		void $now1s;
		return valid ? formatRelativeTime(new Date(ms).toISOString()) : "";
	});

	let title = $derived(valid ? formatAbsoluteTime(new Date(ms).toISOString()) : "");
</script>

{#if valid}
	<time datetime={new Date(ms).toISOString()} {title} class={cn("whitespace-nowrap", className)}>
		{label}
	</time>
{/if}
