<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import MemoryRow from "#lib/memory/MemoryRow.svelte";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import { showMore } from "#lib/page/show-more.ts";

  interface Props {
    /** The last written first. */
    memories: ReadonlyArray<MemoryView>;
    /** Whether each says where it belongs, for a list of more than one place. */
    showsPlace?: boolean;
    /** What names the list. */
    label: string;
  }

  let { memories, showsPlace = false, label }: Props = $props();

  const step = 20;

  const count = $derived(page.state.shown ?? step);

  let list = $state<HTMLElement>();

  /** The button goes with the last page, so the keyboard goes on from the first memory added. */
  async function showOlder() {
    const added = list?.children.length ?? 0;

    await showMore(count + step);

    list?.querySelectorAll<HTMLElement>(":scope > li")[added]?.focus();
  }
</script>

<ul bind:this={list} aria-label={label} class="divide-y">
  {#each memories.slice(0, count) as memory (memory.id)}
    <MemoryRow {memory} {showsPlace} />
  {/each}
</ul>
{#if memories.length > count}
  <Button variant="outline" class="mt-3 justify-self-start max-sm:h-11" onclick={showOlder}
    >Show older</Button
  >
{/if}
