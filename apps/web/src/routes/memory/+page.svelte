<script lang="ts">
  import { resolve } from "$app/paths";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import ForgottenMemories from "#lib/memory/ForgottenMemories.svelte";
  import { listForgotten, listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryFinder from "#lib/memory/MemoryFinder.svelte";
  import MemoryList from "#lib/memory/MemoryList.svelte";
  import MemoryPlaces from "#lib/memory/MemoryPlaces.svelte";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  // An agent can remember or forget while you read. Before the read below, so a change while it loads counts too.
  afterActivity(() => [listMemories(), listForgotten()]);

  const memories = $derived(await listMemories());
  const forgotten = $derived(await listForgotten());
</script>

<PageTitle title="Memory" />
<PageBar title="Memory" />

<PageColumn>
  <MemoryFinder {memories} showsPlace>
    {#snippet headline()}
      <Headline>
        {#if memories.length === 0}
          Nothing remembered yet
        {:else}
          Your agents remember {memories.length === 1 ? "one thing" : `${memories.length} things`}
        {/if}
      </Headline>
    {/snippet}

    <section class="grid grid-cols-1 gap-1 empty:hidden">
      <MemoryList {memories} most={5} showsPlace label="Lately">
        {#snippet heading()}
          <h2 class="text-xs font-medium text-muted-foreground">Lately</h2>
        {/snippet}
        {#snippet empty()}
          <EmptyScreen isAlone={forgotten.length === 0}>
            Tell an agent something that will matter again, and it keeps it here for later threads.
            Or <a
              href={resolve("/memory/everywhere")}
              class="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >write it yourself</a
            >.
          </EmptyScreen>
        {/snippet}
      </MemoryList>
    </section>
    {#if memories.length > 0}
      <MemoryPlaces />
    {/if}
    <ForgottenMemories />
  </MemoryFinder>
</PageColumn>
