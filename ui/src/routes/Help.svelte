<script lang="ts">
	import { replace } from "svelte-spa-router";
	import { prefetchKeepAlive } from "../lib/routes.js";
	import { helpAgentEnabled } from "../stores/api.js";

	// /help is a legacy bookmark, not a separate space anymore. Warm the
	// keep-alive playground import first, then land on its docs mode. App.svelte
	// owns the helpAgentEnabled.disable guard and sends disabled installs home.
	$effect(() => {
		if (!$helpAgentEnabled) return;
		void prefetchKeepAlive("playground")
			.catch(() => {
				// The loader resets itself on failure; navigation still gives
				// the page one more chance to import.
			})
			.finally(() => void replace("/playground?tab=docs"));
	});
</script>

<div class="text-muted-foreground p-6 text-sm">正在打开文档问答助手…</div>