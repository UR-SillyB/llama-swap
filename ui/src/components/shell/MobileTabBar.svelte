<script lang="ts">
	import { FileText, Gauge, Home, MessageSquare, WandSparkles } from "@lucide/svelte";
	import { cn } from "$lib/utils.js";
	import { apps } from "$lib/apps.js";
	import { currentRoute } from "../../stores/route.js";
	import { helpAgentEnabled } from "../../stores/api.js";

	const studio = apps.find((app) => app.id === "image-gateway")!;
	const mineru = apps.find((app) => app.id === "mineru")!;

	let isPlaygroundSpace = $derived(
		$currentRoute === "/playground" || ($helpAgentEnabled && $currentRoute === "/help"),
	);

	const itemClass =
		"text-muted-foreground focus-visible:ring-ring/50 flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1 text-[11px] font-medium outline-none focus-visible:ring-2";
	const activeClass = "text-primary";
</script>

<nav
	class="bg-background/95 fixed inset-x-0 bottom-0 z-40 flex h-14 items-stretch gap-1 border-t px-2 backdrop-blur md:hidden"
	aria-label="移动端主要空间"
>
	<a href="../" class={itemClass}>
		<Home class="size-5" aria-hidden="true" />
		<span>首页</span>
	</a>
	<a
		href="#/playground"
		class={cn(itemClass, !isPlaygroundSpace && "hidden")}
		aria-current={$currentRoute === "/playground" || $currentRoute === "/help" ? "page" : undefined}
	>
		<MessageSquare class="size-5" aria-hidden="true" />
		<span>对话</span>
	</a>
	<a href={studio.href} class={itemClass}>
		<WandSparkles class="size-5" aria-hidden="true" />
		<span>创作</span>
	</a>
	<a href={mineru.href} class={itemClass}>
		<FileText class="size-5" aria-hidden="true" />
		<span>文档</span>
	</a>
	<a
		href="#/"
		class={cn(itemClass, isPlaygroundSpace && "hidden", !isPlaygroundSpace && activeClass)}
		aria-current={!isPlaygroundSpace ? "page" : undefined}
	>
		<Gauge class="size-5" aria-hidden="true" />
		<span>运维</span>
	</a>
</nav>