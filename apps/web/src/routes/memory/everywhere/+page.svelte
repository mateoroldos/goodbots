<script lang="ts">
  import { resolve } from "$app/paths";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryFinder from "#lib/memory/MemoryFinder.svelte";
  import MemoryList from "#lib/memory/MemoryList.svelte";
  import WriteMemory from "#lib/memory/WriteMemory.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  // An agent can remember or forget while you read. Before the read below, so a change while it loads counts too.
  afterActivity(() => [listMemories()]);

  const memories = $derived((await listMemories()).filter(({ project }) => project === undefined));
</script>

<PageTitle title="Memory, Everywhere" />
<PageBar title="Everywhere" parents={[{ title: "Memory", href: resolve("/memory") }]} />

<PageColumn>
  <MemoryFinder {memories}>
    {#snippet headline()}
      <Headline>
        {#if memories.length === 0}
          Nothing remembered
        {:else}
          {memories.length === 1 ? "One thing" : `${memories.length} things`}
        {/if}
        for every thread
      </Headline>
    {/snippet}

    <section class="grid grid-cols-1">
      <MemoryList {memories} label="Everywhere" />
      <WriteMemory />
    </section>
  </MemoryFinder>
</PageColumn>
