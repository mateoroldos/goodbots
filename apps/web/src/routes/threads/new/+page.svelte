<script lang="ts">
  import { page } from "$app/state";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  /** The project you opened it from, if any. */
  const projectId = $derived(page.url.searchParams.get("projectId") ?? undefined);
</script>

<div class="flex flex-1 flex-col">
  <header class="flex items-baseline gap-2 border-b px-8 py-4">
    <h1 class="text-lg font-semibold tracking-tight">New thread</h1>
    <span class="text-sm text-muted-foreground">It is saved with your first message.</span>
  </header>

  <div class="mx-auto flex w-full max-w-2xl flex-1 flex-col px-8 py-8 max-sm:px-4">
    {#key projectId}
      <NewThreadBox {projectId} autofocus />
    {/key}
  </div>
</div>
