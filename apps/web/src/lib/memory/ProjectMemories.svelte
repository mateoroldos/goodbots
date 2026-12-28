<script lang="ts">
  import { resolve } from "$app/paths";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryList from "#lib/memory/MemoryList.svelte";
  import WriteMemory from "#lib/memory/WriteMemory.svelte";

  let { projectId }: { projectId: string } = $props();

  /** How many it shows before it sends you to their page. */
  const most = 5;

  const memories = $derived(
    (await listMemories()).filter(({ project }) => project?.id === projectId),
  );
</script>

<section class="grid grid-cols-1 gap-1">
  <h2 class="text-xs font-medium text-muted-foreground">Remembered for this project</h2>
  <MemoryList {memories} {most} label="Remembered for this project" />
  {#if memories.length > most}
    <a
      href={resolve("/memory/[place]", { place: projectId })}
      class="mt-1 justify-self-start rounded-sm py-1.5 text-sm font-medium text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
      >All {memories.length}</a
    >
  {/if}
  <WriteMemory {projectId} />
</section>
