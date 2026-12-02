<script lang="ts">
  import type { Component } from "svelte";
  import { get } from "svelte/store";
  import ChatInterface from "../components/playground/ChatInterface.svelte";
  import ImageInterface from "../components/playground/ImageInterface.svelte";
  import AudioInterface from "../components/playground/AudioInterface.svelte";
  import SpeechInterface from "../components/playground/SpeechInterface.svelte";
  import RealtimeInterface from "../components/playground/RealtimeInterface.svelte";
  import RerankInterface from "../components/playground/RerankInterface.svelte";
  import ConcurrencyInterface from "../components/playground/ConcurrencyInterface.svelte";
  import { PageContainer, PageHeader, SegmentedControl } from "../components/kit/index.js";
  import { refreshPlaygroundModels } from "$lib/hooks/playground-models.svelte";
  import { location as routerLocation } from "svelte-spa-router";
  import { readQueryValue, routeQuery, setQuery } from "../lib/urlState";
  import {
    isPlaygroundTab,
    playgroundTabs,
    requestPlaygroundModel,
    resetUnknownPlaygroundTab,
    selectedPlaygroundTab,
    type PlaygroundTab,
  } from "../stores/playground";

  const tabComponents: Record<PlaygroundTab, Component> = {
    chat: ChatInterface,
    images: ImageInterface,
    speech: SpeechInterface,
    audio: AudioInterface,
    realtime: RealtimeInterface,
    rerank: RerankInterface,
    concurrency: ConcurrencyInterface,
  };

  const tabOptions = playgroundTabs.map((tab) => ({ value: tab.id, label: tab.label }));

  // A valid deep link wins over the persisted tab. Unknown/removed tabs keep
  // the stored default and are replaced in the URL by the effects below.
  const initialTab = readQueryValue("tab");
  resetUnknownPlaygroundTab();
  if (isPlaygroundTab(initialTab)) selectedPlaygroundTab.set(initialTab);

  let observedQueryTab = initialTab;
  let observedModel = readQueryValue("model");
  let playgroundActive = get(routerLocation) === "/playground";
  if (observedModel) requestPlaygroundModel(get(selectedPlaygroundTab), observedModel);

  refreshPlaygroundModels();

  // The pages stay mounted, so only consume query parameters while this route
  // is visible. Re-entering the page reapplies its deep link, while tab clicks
  // merely echo the selection back into the URL without adding history.
  //
  // $routerLocation (the router's own store) is the guard, not $currentRoute:
  // the latter only changes once the next route has loaded, so between the
  // hash changing and that moment this effect would otherwise see the next
  // route's empty querystring and write this page's tab into its URL.
  $effect(() => {
    const active = $routerLocation === "/playground";
    const query = $routeQuery;
    const queryTab = query.get("tab");
    const queryModel = query.get("model");

    if (!active) {
      playgroundActive = false;
      return;
    }

    const entered = !playgroundActive;
    playgroundActive = true;

    if (entered || queryTab !== observedQueryTab) {
      if (isPlaygroundTab(queryTab)) {
        if (get(selectedPlaygroundTab) !== queryTab) selectedPlaygroundTab.set(queryTab);
      } else {
        setQuery({ tab: get(selectedPlaygroundTab) }, { replace: true });
      }
    }

    if (entered || queryModel !== observedModel) {
      if (queryModel) requestPlaygroundModel(get(selectedPlaygroundTab), queryModel);
    }

    observedQueryTab = queryTab;
    observedModel = queryModel;
  });

  $effect(() => {
    const tab = $selectedPlaygroundTab;
    if ($routerLocation !== "/playground") return;
    if (readQueryValue("tab") !== tab) setQuery({ tab }, { replace: true });
  });
</script>

<PageContainer layout="workbench">
  <PageHeader title="在线测试" compact>
    {#snippet actions()}
      <!-- Phones use the topbar breadcrumb's tab picker instead. -->
      <SegmentedControl
        options={tabOptions}
        bind:value={$selectedPlaygroundTab}
        ariaLabel="测试标签页"
        class="hidden sm:inline-flex"
      />
    {/snippet}
  </PageHeader>

  <div class="min-h-0 flex-1 px-4 pb-4 pt-4 sm:px-6 sm:pb-6">
    <div class="relative h-full min-h-0">
      {#each playgroundTabs as tab (tab.id)}
        {@const TabComponent = tabComponents[tab.id]}
        <div class="h-full min-h-0" class:hidden={$selectedPlaygroundTab !== tab.id}>
          <TabComponent />
        </div>
      {/each}
    </div>
  </div>
</PageContainer>
