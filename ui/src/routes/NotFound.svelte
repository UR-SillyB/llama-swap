<script lang="ts">
	import { FileQuestion } from "@lucide/svelte";
	import { location } from "svelte-spa-router";
	import { Button } from "$lib/components/ui/button/index.js";
	import { EmptyState, PageContainer, PageHeader } from "../components/kit/index.js";

	// Opens the palette through the window event App.svelte listens for
	// ("open-command-palette"); the lazy-loaded palette lives there.
	function openCommandPalette(): void {
		window.dispatchEvent(new CustomEvent("open-command-palette"));
	}
</script>

<PageContainer layout="form">
	<PageHeader title="页面不存在" />
	<EmptyState
		icon={FileQuestion}
		description="地址 {$location} 不存在，请检查链接。"
		class="py-16"
	>
		{#snippet action()}
			<!-- Kit Button renders a plain anchor, so the href uses the hash form
			     (link convention in lib/routes.ts). -->
			<Button href="#/activity">返回请求活动</Button>
			<Button variant="ghost" onclick={openCommandPalette}>打开命令面板 (⌘K)</Button>
		{/snippet}
	</EmptyState>
</PageContainer>
