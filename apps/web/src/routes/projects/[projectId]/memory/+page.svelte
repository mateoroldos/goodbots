<script lang="ts">
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryFinder from "#lib/memory/MemoryFinder.svelte";
  import MemoryList from "#lib/memory/MemoryList.svelte";
  import WriteMemory from "#lib/memory/WriteMemory.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";

  // An agent can remember or forget while you read. Before the read below, so a change while it loads counts too.
  afterActivity(() => [listMemories()]);

  const project = $derived(await getProject(page.params.projectId ?? ""));

  const memories = $derived(
    (await listMemories()).filter((memory) => memory.project?.id === project.id),
  );
</script>

<PageTitle title="Memory, {project.title}" />

<PageColumn isWide>
  <MemoryFinder {memories} label="Find a memory">
    {#snippet headline()}
      <Headline>
        {#if memories.length === 0}
          Nothing remembered yet
        {:else}
          {memories.length === 1 ? "One thing" : `${memories.length} things`} to remember
        {/if}
      </Headline>
    {/snippet}

    <section class="grid grid-cols-1">
      <MemoryList {memories} label="Remembered for this project" />
      <WriteMemory projectId={project.id} />
    </section>
  </MemoryFinder>
</PageColumn>
