<script lang="ts">
  import { listForgotten } from "#lib/memory/memory.remote.ts";
  import MemoryRow from "#lib/memory/MemoryRow.svelte";
  import Fold from "#lib/page/Fold.svelte";
  import Rows from "#lib/page/Rows.svelte";

  const forgotten = $derived(await listForgotten());

  let hasOpened = $state(false);
  let summary = $state<HTMLElement>();
</script>

<!-- It stays once you opened it, so the keyboard keeps its place when the last one is back. -->
{#if forgotten.length > 0 || hasOpened}
  <Fold bind:ref={summary} class="font-medium" onopen={() => (hasOpened = true)}>
    {#snippet title()}{forgotten.length === 0
        ? "Nothing forgotten"
        : `Forgotten, ${forgotten.length}`}{/snippet}
    <Rows label="Forgotten">
      {#each forgotten as memory (memory.id)}
        <MemoryRow {memory} showsPlace isForgotten onunforget={() => summary?.focus()} />
      {/each}
    </Rows>
  </Fold>
{/if}
