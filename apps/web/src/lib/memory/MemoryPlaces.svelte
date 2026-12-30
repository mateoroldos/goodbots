<script lang="ts">
  import CaretRightIcon from "phosphor-svelte/lib/CaretRightIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import { memoryPage } from "#lib/memory/memory-page.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import PageSection from "#lib/page/PageSection.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";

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
  <ul class="divide-y text-sm">
    {#each places as { id, title, count } (id)}
      {@const isEverywhere = id === "everywhere"}
      {@const Icon = isEverywhere ? GlobeIcon : FolderIcon}
      <li>
        <!-- eslint-disable svelte/no-navigation-without-resolve -- `memoryPage` resolves it -->
        <a
          href={memoryPage(id)}
          class="group flex items-center gap-3 rounded-sm py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
        >
          <Icon aria-hidden="true" class="size-4 shrink-0" />
          <span class="min-w-0 flex-1 truncate">
            <span class="font-medium underline-offset-4 group-hover:underline">{title}</span>
            {#if isEverywhere}
              <span class="ml-1 text-muted-foreground">For every thread</span>
            {/if}
          </span>
          <span class="text-muted-foreground tabular-nums">{count}</span>
          <CaretRightIcon aria-hidden="true" class="size-3 shrink-0 text-muted-foreground" />
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      </li>
    {/each}
  </ul>
</PageSection>
