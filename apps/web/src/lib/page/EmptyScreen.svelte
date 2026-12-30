<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    /** Whether only the headline stands beside it. Not on a project's tabs, whose headline keeps its place. */
    isAlone?: boolean;
    /** What goes here, in a sentence. */
    children: Snippet;
    /** The one button, where nothing comes until you start it. */
    action?: Snippet | undefined;
  }

  let { isAlone = true, children, action }: Props = $props();
</script>

<!-- What a page says under its headline while it has nothing to list. When it is alone, `PageColumn` and `Headline` stand
     in the middle with it. -->
<div data-empty={isAlone ? "" : undefined} class="data-empty:mx-auto data-empty:text-center">
  <p class="max-w-88 text-sm/relaxed text-balance text-muted-foreground">{@render children()}</p>
  {#if action}
    <div class="mt-6">{@render action()}</div>
  {/if}
</div>
