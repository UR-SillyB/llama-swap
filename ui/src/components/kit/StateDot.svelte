<script lang="ts">
	import { cn } from "$lib/utils.js";
	import type { Tone } from "$lib/status";

	interface Props {
		tone: Tone;
		/** Only animate when explicitly asked; no idle infinite animations. */
		pulse?: boolean;
		/** Accessible name; renders role="img" when given. */
		label?: string;
		class?: string;
	}

	let { tone, pulse = false, label, class: className }: Props = $props();

	const toneClasses: Record<Tone, string> = {
		neutral: "bg-muted-foreground/60",
		brand: "bg-primary",
		success: "bg-success",
		warning: "bg-warning",
		destructive: "bg-destructive",
		info: "bg-info",
	};
</script>

<span
	class={cn("inline-block size-2 shrink-0 rounded-full", toneClasses[tone], pulse && "animate-pulse", className)}
	role={label ? "img" : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : "true"}
></span>
