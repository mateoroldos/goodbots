<script lang="ts">
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import { memoryPage } from "#lib/memory/memory-page.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import PageSection from "#lib/page/PageSection.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import Rows from "#lib/page/Rows.svelte";
  import RowLink from "#lib/page/RowLink.svelte";

  const memories = $derived(await listMemories());
  const projects = $derived(await listProjects());

  const countIn = (projectId: string | undefined) =>
    memories.filter(({ project }) => project?.id === projectId).length;

  // Everywhere stays without one: it is where you write what every thread should know.
  const places = $derived(
    [
      { id: "everywhere", title: "Everywhere", count: countIn(undefined) },
      ...projects.map(({ id, title }) => ({ id, title, count: countIn(id) })),
    ].filter(({ id, count }) => count > 0 || id === "everywhere"),
  );
</script>

<PageSection title="Where they belong">
  <Rows>
    {#each places as { id, title, count } (id)}
      {@const isEverywhere = id === "everywhere"}
      {@const Icon = isEverywhere ? GlobeIcon : FolderIcon}
      <RowLink href={memoryPage(id)} {Icon}>
        <span class="min-w-0 flex-1 truncate">
          <span class="font-medium underline-offset-4 group-hover:underline">{title}</span>
          {#if isEverywhere}
            <span class="ml-1 text-muted-foreground">For every thread</span>
          {/if}
        </span>
        <span class="text-muted-foreground tabular-nums">{count}</span>
      </RowLink>
    {/each}
  </Rows>
</PageSection>
