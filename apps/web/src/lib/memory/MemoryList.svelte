<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import type { Snippet } from "svelte";
  import MemoryRow from "#lib/memory/MemoryRow.svelte";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import { showMore } from "#lib/page/show-more.ts";

  interface Props {
    /** The last remembered first. */
    memories: ReadonlyArray<MemoryView>;
    /** How many it shows, for a list that has a page of its own elsewhere. */
    most?: number;
    /** Whether each says where it belongs, for a list of more than one place. */
    showsPlace?: boolean;
    /** It stands under the reply that saved them: in a box, as what you can take back in a thread does. */
    isInThread?: boolean;
    /** What names the list. */
    label: string;
    /** What stands above it, or in its box, when it is there only with the list. */
    heading?: Snippet;
    /** What shows in the list's place while it has no row. */
    empty?: Snippet;
  }

  let {
    memories,
    most,
    showsPlace = false,
    isInThread = false,
    label,
    heading,
    empty,
  }: Props = $props();

  // Those you pressed, as they were then. Each keeps its place until you leave the page, whatever becomes of it: to undo,
  // or to go on writing.
  let kept = $state.raw<ReadonlyArray<MemoryView>>([]);

  const all = $derived(await listMemories());

  const step = 20;

  /** How far down the memory the page was opened at stands, so it shows however old it is. */
  const linked = $derived(memories.findIndex(({ id }) => page.url.hash === `#${id}`) + 1);

  const count = $derived(most ?? Math.max(page.state.shown ?? step, linked));

  const rows = $derived.by(() => {
    const shown = memories.slice(0, count);

    const others = kept
      .filter(({ id }) => shown.every((memory) => memory.id !== id))
      .map((memory) => all.find(({ id }) => id === memory.id) ?? memory);

    // Ids sort by when each was first remembered, so an answer or an edit moves no row.
    return [...shown, ...others].toSorted((one, other) => (one.id < other.id ? 1 : -1));
  });

  let list = $state<HTMLElement>();

  /** The button goes with the last page, so the keyboard goes on from the first memory added. */
  async function showOlder() {
    const added = rows.length;

    await showMore(count + step);

    list?.querySelectorAll<HTMLElement>("li")[added]?.focus();
  }
</script>

{#if rows.length > 0}
  <div
    class={[
      "grid grid-cols-1 gap-1",
      isInThread && "overflow-hidden rounded-xl border px-4 py-3 shadow-xs",
    ]}
  >
    {@render heading?.()}
    <ul bind:this={list} aria-label={label}>
      {#each rows as memory (memory.id)}
        <MemoryRow
          {memory}
          {showsPlace}
          {isInThread}
          isForgotten={all.every(({ id }) => id !== memory.id)}
          onpress={() => (kept = [...kept.filter(({ id }) => id !== memory.id), memory])}
        />
      {/each}
    </ul>
  </div>
  {#if most === undefined && memories.length > count}
    <Button variant="outline" class="mt-3 justify-self-start max-sm:h-11" onclick={showOlder}
      >Show older</Button
    >
  {/if}
{:else}
  {@render empty?.()}
{/if}
