<script lang="ts">
  import BookmarkSimpleIcon from "phosphor-svelte/lib/BookmarkSimpleIcon";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import MemoryList from "#lib/memory/MemoryList.svelte";

  /** The turn they were said in. */
  let { turnId }: { turnId: string } = $props();

  const memories = $derived((await listMemories()).filter((memory) => memory.turnId === turnId));
</script>

<!-- Where it happened, so you see at once when outside text may be behind a memory, and can answer with one press. -->
<section class="grid grid-cols-1 empty:hidden">
  <MemoryList {memories} label="Remembered here" isInThread>
    {#snippet heading()}
      <h2 class="flex items-center gap-2 pb-1 text-xs font-medium text-muted-foreground">
        <BookmarkSimpleIcon aria-hidden="true" class="size-4" />Remembered
      </h2>
    {/snippet}
  </MemoryList>
</section>
