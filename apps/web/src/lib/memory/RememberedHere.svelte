<script lang="ts">
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryList from "#lib/memory/MemoryList.svelte";

  /** The turn they were said in. */
  let { turnId }: { turnId: string } = $props();

  const memories = $derived((await listMemories()).filter((memory) => memory.turnId === turnId));
</script>

<!-- Where it happened, so you see at once when outside text may be behind a memory, and can answer with one press. -->
<section class="grid grid-cols-1 empty:hidden">
  <MemoryList {memories} label="Remembered here">
    {#snippet heading()}
      <h2 class="text-xs font-medium text-muted-foreground">Remembered</h2>
    {/snippet}
  </MemoryList>
</section>
