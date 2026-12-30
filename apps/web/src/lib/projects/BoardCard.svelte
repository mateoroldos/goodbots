<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    /** What stands at the other end of its heading. */
    aside?: Snippet;
    /** It holds cards of its own, so it isn't one. */
    isBare?: boolean;
    children: Snippet;
  }

  let { title, aside, isBare = false, children }: Props = $props();

  const id = $props.id();
</script>

<!-- A part of a project's Board. What it holds has lines, never a box. -->
<section
  aria-labelledby={id}
  class={[
    "grid grid-cols-1 content-start",
    isBare ? "gap-2.5" : "gap-1 rounded-xl border bg-card px-5 pt-4 pb-2.5 shadow-xs",
  ]}
>
  <div class="flex flex-wrap items-baseline justify-between gap-x-3">
    <h2 {id} class="min-w-0 text-base font-medium wrap-anywhere">{title}</h2>
    {@render aside?.()}
  </div>
  {@render children()}
</section>
