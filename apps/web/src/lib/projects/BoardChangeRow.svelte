<script lang="ts">
  import type { Snippet } from "svelte";
  import { action } from "#lib/action.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    /** What the turn did: "Link added". */
    did: string;
    /** What it did that to, by its name. */
    title: string;
    /** What undoing it here came to: "Undone". */
    undone: string | undefined;
    undo: () => Promise<void>;
    children: Snippet;
  }

  let { did, title, undone, undo, children }: Props = $props();

  let row = $state<HTMLLIElement>();

  const undoing = action(async () => {
    await undo();
    // The button goes with what it did.
    row?.focus();
  });
</script>

<li
  bind:this={row}
  tabindex="-1"
  class="flex flex-wrap items-center gap-x-3 rounded-sm py-1 outline-none sm:min-h-9 max-sm:min-h-13 focus-visible:ring-3 focus-visible:ring-ring/50"
>
  <div class="flex min-w-0 flex-1 basis-40 flex-wrap items-baseline gap-x-2 gap-y-1">
    <span class="text-xs text-muted-foreground" role="status">{undone ?? did}</span>
    {@render children()}
  </div>
  {#if undone === undefined}
    <WorkButton
      variant="ghost"
      size="sm"
      class="-mr-2.5 text-muted-foreground max-sm:h-11"
      aria-label="Undo: {did}, {title}"
      isWorking={undoing.isWorking}
      onclick={undoing.run}>Undo</WorkButton
    >
  {/if}
  {#if undoing.failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{undoing.failure}</p>
  {/if}
</li>
