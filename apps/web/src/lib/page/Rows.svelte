<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    /** What the list holds, where no heading says it. */
    label?: string;
    /** Whether the order says something, as in what happened. */
    isOrdered?: boolean;
    ref?: HTMLElement | null;
    children: Snippet;
  }

  let { label, isOrdered = false, ref = $bindable(null), children }: Props = $props();
</script>

<!-- A list with a line between its rows, each 40px high or more, and 44px on a phone. -->
<svelte:element
  this={isOrdered ? "ol" : "ul"}
  bind:this={ref}
  aria-label={label}
  class="grid grid-cols-1 divide-y text-sm *:min-h-10 max-md:*:min-h-11"
>
  {@render children()}
</svelte:element>
