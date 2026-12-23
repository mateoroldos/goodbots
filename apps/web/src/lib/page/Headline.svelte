<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    /** For the page to give it the focus, when what had it is gone. */
    ref?: HTMLElement | undefined;
    children: Snippet;
  }

  let { ref = $bindable(), children }: Props = $props();
</script>

<h1
  bind:this={ref}
  tabindex="-1"
  class="self-start justify-self-start rounded-sm font-serif text-3xl tracking-tight text-balance wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
  {@render children()}
</h1>
