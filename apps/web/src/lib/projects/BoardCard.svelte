<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, children }: { title: string; children: Snippet } = $props();

  const id = $props.id();
</script>

<!-- A part of a project's Board. What it holds has lines, never a box. -->
<section
  aria-labelledby={id}
  class="grid grid-cols-1 gap-1 rounded-xl border bg-card px-5 pt-4 pb-2.5 shadow-xs"
>
  <h2 {id} class="text-base font-medium wrap-anywhere">{title}</h2>
  {@render children()}
</section>
