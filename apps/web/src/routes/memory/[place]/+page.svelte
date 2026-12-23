<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import XIcon from "phosphor-svelte/lib/XIcon";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryFinder from "#lib/memory/MemoryFinder.svelte";
  import MemoryList from "#lib/memory/MemoryList.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import { followInstall } from "#lib/threads/threads.remote.ts";

  // An agent can remember or forget while you read. Before the read below, so a change while it loads counts too.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => [listMemories()],
  );

  const place = $derived(page.params.place ?? "");
  const project = $derived(place === "everywhere" ? undefined : await getProject(place));
  const title = $derived(project?.title ?? "Everywhere");

  const memories = $derived(
    (await listMemories()).filter((memory) => memory.project?.id === project?.id),
  );
</script>

<PageTitle title="Memory, {title}" />

<!-- Another place starts afresh: what you look for, and how far back you went. -->
{#key place}
  <PageColumn>
    <MemoryFinder {memories} label={project ? `Find in ${title}` : "Find a memory"}>
      {#snippet headline()}
        <Headline>
          {#if memories.length === 0}
            Nothing remembered
          {:else}
            {memories.length === 1 ? "One thing" : `${memories.length} things`}
          {/if}
          {project ? `in ${title}` : "for every thread"}
        </Headline>
        <a
          href={resolve("/memory")}
          class="flex h-8 max-w-full min-w-0 items-center gap-2 justify-self-start rounded-lg bg-muted px-2.5 text-sm font-medium outline-none hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:h-11"
        >
          <span class="truncate">{title}</span>
          <XIcon aria-hidden="true" class="size-3.5 shrink-0 text-muted-foreground" />
          <span class="sr-only">Back to every memory</span>
        </a>
      {/snippet}

      <section class="grid grid-cols-1"><MemoryList {memories} label={title} /></section>
    </MemoryFinder>
  </PageColumn>
{/key}
