<script lang="ts">
  import MagnifyingGlassIcon from "phosphor-svelte/lib/MagnifyingGlassIcon";
  import { Input } from "@goodbots/ui/ui/input";
  import type { Snippet } from "svelte";
  import { matching } from "#lib/memory/find.ts";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import MemoryList from "#lib/memory/MemoryList.svelte";

  interface Props {
    /** What it finds among. */
    memories: ReadonlyArray<MemoryView>;
    /** Whether what it finds says where it belongs. */
    showsPlace?: boolean;
    /** What the field says: "Find a memory". */
    label: string;
    headline: Snippet;
    /** The page while you look for nothing. */
    children: Snippet;
  }

  let { memories, showsPlace = false, label, headline, children }: Props = $props();

  let words = $state("");

  const found = $derived(matching(memories, words));
</script>

<header class="flex items-start justify-between gap-x-6 gap-y-4 max-sm:flex-col">
  <div class="grid min-w-0 flex-1 grid-cols-1 gap-3 max-sm:w-full">{@render headline()}</div>
  {#if memories.length > 0 || words !== ""}
    <div class="relative w-full shrink-0 sm:mt-1 sm:w-50">
      <MagnifyingGlassIcon
        aria-hidden="true"
        class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        class="pl-8 max-sm:h-11"
        bind:value={words}
      />
    </div>
  {/if}
</header>

{#if words.trim() === ""}
  {@render children()}
{:else}
  <section class="grid grid-cols-1 gap-1">
    <p role="status" class="text-xs font-medium wrap-anywhere text-muted-foreground">
      {found.length === 0 ? "Nothing remembered has" : `${found.length} with`} “{words.trim()}”
    </p>
    <!-- Other words find afresh: what you forgot stays only while you look for the same. -->
    {#key words}
      <MemoryList memories={found} {showsPlace} label="Found" />
    {/key}
  </section>
{/if}
