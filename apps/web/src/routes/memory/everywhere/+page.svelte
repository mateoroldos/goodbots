<script lang="ts">
  import { resolve } from "$app/paths";
  import XIcon from "phosphor-svelte/lib/XIcon";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryFinder from "#lib/memory/MemoryFinder.svelte";
  import MemoryList from "#lib/memory/MemoryList.svelte";
  import WriteMemory from "#lib/memory/WriteMemory.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  // An agent can remember or forget while you read. Before the read below, so a change while it loads counts too.
  afterActivity(() => [listMemories()]);

  const memories = $derived((await listMemories()).filter(({ project }) => project === undefined));
</script>

<PageTitle title="Memory, Everywhere" />

<PageColumn>
  <MemoryFinder {memories} label="Find a memory">
    {#snippet headline()}
      <Headline>
        {#if memories.length === 0}
          Nothing remembered
        {:else}
          {memories.length === 1 ? "One thing" : `${memories.length} things`}
        {/if}
        for every thread
      </Headline>
      <a
        href={resolve("/memory")}
        class="flex h-8 max-w-full min-w-0 items-center gap-2 justify-self-start rounded-lg bg-muted px-2.5 text-sm font-medium outline-none hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:h-11"
      >
        <span class="truncate">Everywhere</span>
        <XIcon aria-hidden="true" class="size-3.5 shrink-0 text-muted-foreground" />
        <span class="sr-only">Back to every memory</span>
      </a>
    {/snippet}

    <section class="grid grid-cols-1">
      <MemoryList {memories} label="Everywhere" />
      <WriteMemory />
    </section>
  </MemoryFinder>
</PageColumn>
