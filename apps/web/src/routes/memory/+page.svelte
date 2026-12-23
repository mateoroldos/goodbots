<script lang="ts">
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import ForgottenMemories from "#lib/memory/ForgottenMemories.svelte";
  import { listForgotten, listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryFinder from "#lib/memory/MemoryFinder.svelte";
  import MemoryList from "#lib/memory/MemoryList.svelte";
  import MemoryPlaces from "#lib/memory/MemoryPlaces.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { followInstall } from "#lib/threads/threads.remote.ts";

  // An agent can remember or forget while you read. Before the read below, so a change while it loads counts too.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => [listMemories(), listForgotten()],
  );

  const memories = $derived(await listMemories());
</script>

<PageTitle title="Memory" />

<PageColumn>
  <MemoryFinder {memories} showsPlace label="Find a memory">
    {#snippet headline()}
      <Headline>
        {#if memories.length === 0}
          Nothing remembered yet
        {:else}
          Your agents remember {memories.length === 1 ? "one thing" : `${memories.length} things`}
        {/if}
      </Headline>
      {#if memories.length === 0}
        <p class="text-sm text-muted-foreground">
          What you tell an agent that will matter again, it keeps here for later threads.
        </p>
      {/if}
    {/snippet}

    <section class="grid grid-cols-1 gap-1 empty:hidden">
      <MemoryList {memories} most={5} showsPlace label="Lately">
        {#snippet heading()}
          <h2 class="text-xs font-medium text-muted-foreground">Lately</h2>
        {/snippet}
      </MemoryList>
    </section>
    {#if memories.length > 0}
      <MemoryPlaces />
    {/if}
    <ForgottenMemories />
  </MemoryFinder>
</PageColumn>
