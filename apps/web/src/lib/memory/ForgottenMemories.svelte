<script lang="ts">
  import { listForgotten } from "#lib/memory/memory.remote.ts";
  import MemoryRow from "#lib/memory/MemoryRow.svelte";
  import Rows from "#lib/page/Rows.svelte";

  const forgotten = $derived(await listForgotten());

  let hasOpened = $state(false);
  let summary = $state<HTMLElement>();
</script>

<!-- It stays once you opened it, so the keyboard keeps its place when the last one is back. -->
{#if forgotten.length > 0 || hasOpened}
  <details ontoggle={() => (hasOpened = true)}>
    <summary
      bind:this={summary}
      class="w-fit cursor-pointer rounded-sm py-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:py-3"
      >{forgotten.length === 0 ? "Nothing forgotten" : `Forgotten, ${forgotten.length}`}</summary
    >
    <Rows label="Forgotten">
      {#each forgotten as memory (memory.id)}
        <MemoryRow {memory} showsPlace isForgotten onunforget={() => summary?.focus()} />
      {/each}
    </Rows>
  </details>
{/if}
