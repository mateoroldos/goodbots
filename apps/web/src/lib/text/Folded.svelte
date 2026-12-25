<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();

  /** The most height it takes before you ask for all of it, about 12 lines. */
  const most = 240;

  let height = $state(0);
  let isWhole = $state(false);

  const isLong = $derived(height > most);
</script>

<!-- What is long shows its start, and the rest when you ask. -->
<div>
  <div class="overflow-hidden" style:max-height={isLong && !isWhole ? `${most}px` : undefined}>
    <div bind:clientHeight={height}>{@render children()}</div>
  </div>
  {#if isLong}
    <button
      type="button"
      aria-expanded={isWhole}
      class="mt-1 w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11"
      onclick={() => (isWhole = !isWhole)}>{isWhole ? "Show less" : "Show all"}</button
    >
  {/if}
</div>
