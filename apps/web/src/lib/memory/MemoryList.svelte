<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import type { Snippet } from "svelte";
  import MemoryRow from "#lib/memory/MemoryRow.svelte";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import { showMore } from "#lib/page/show-more.ts";

  interface Props {
    /** The last written first. */
    memories: ReadonlyArray<MemoryView>;
    /** How many it shows, for a list that has a page of its own elsewhere. */
    most?: number;
    /** Whether each says where it belongs, for a list of more than one place. */
    showsPlace?: boolean;
    /** What names the list. */
    label: string;
    /** What stands above it, when it is there only with the list. */
    heading?: Snippet;
    /** What shows in the list's place while it has no row. */
    empty?: Snippet;
  }

  let { memories, most, showsPlace = false, label, heading, empty }: Props = $props();

  // Those you forgot here. Each keeps its place, to undo, until you leave the page.
  let forgotten = $state.raw<ReadonlyArray<MemoryView>>([]);

  const isThere = (memoryId: string) => memories.some(({ id }) => id === memoryId);

  const rows = $derived.by(() => {
    const shown = memories.slice(0, most);

    return [
      ...shown,
      ...forgotten.filter(({ id }) => shown.every((memory) => memory.id !== id)),
    ].toSorted((one, other) => (one.at === other.at ? 0 : one.at < other.at ? 1 : -1));
  });

  const step = 20;

  /** How far down the memory the page was opened at stands, so it shows however old it is. */
  const linked = $derived(rows.findIndex(({ id }) => page.url.hash === `#${id}`) + 1);

  const count = $derived(Math.max(page.state.shown ?? step, linked));

  let list = $state<HTMLElement>();

  /** The button goes with the last page, so the keyboard goes on from the first memory added. */
  async function showOlder() {
    const added = list?.children.length ?? 0;

    await showMore(count + step);

    list?.querySelectorAll<HTMLElement>(":scope > li")[added]?.focus();
  }
</script>

{#if rows.length > 0}
  {@render heading?.()}
  <ul bind:this={list} aria-label={label} class="divide-y">
    {#each rows.slice(0, count) as memory (memory.id)}
      <MemoryRow
        {memory}
        {showsPlace}
        isForgotten={!isThere(memory.id)}
        onforget={() => (forgotten = [...forgotten.filter(({ id }) => id !== memory.id), memory])}
      />
    {/each}
  </ul>
  {#if rows.length > count}
    <Button variant="outline" class="mt-3 justify-self-start max-sm:h-11" onclick={showOlder}
      >Show older</Button
    >
  {/if}
{:else}
  {@render empty?.()}
{/if}
