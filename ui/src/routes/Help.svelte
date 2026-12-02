<script lang="ts">
  import DocsInterface from "../components/playground/DocsInterface.svelte";
  import { PageContainer, PageHeader } from "../components/kit/index.js";
  import { refreshPlaygroundModels } from "$lib/hooks/playground-models.svelte";

  /**
   * Help shares the playground's workbench frame, but keeps the documentation
   * assistant's content and interaction model unchanged.
   */
  refreshPlaygroundModels();
</script>

<PageContainer layout="workbench">
  <PageHeader title="帮助" compact />
  <div class="min-h-0 flex-1 px-4 pb-4 pt-4 sm:px-6 sm:pb-6">
    <DocsInterface />
  </div>
</PageContainer>
