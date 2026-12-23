<script lang="ts">
  import { page } from "$app/state";
  import Dock from "#lib/page/Dock.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  /** The project you opened it from, if any. */
  const projectId = $derived(page.url.searchParams.get("projectId") ?? undefined);
</script>

<PageTitle title="New thread" />

<PageColumn>
  <hgroup class="grid gap-3">
    <Headline>New thread</Headline>
    <p class="text-sm text-muted-foreground">It is saved with your first message.</p>
  </hgroup>

  <Dock>
    {#key projectId}
      <NewThreadBox {projectId} autofocus />
    {/key}
  </Dock>
</PageColumn>
