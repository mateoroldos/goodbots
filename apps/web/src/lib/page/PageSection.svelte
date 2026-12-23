<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, children }: { title: string; children: Snippet } = $props();

  const id = $props.id();
</script>

<section aria-labelledby={id} class="grid grid-cols-1 gap-1">
  <h2 {id} class="text-xs font-medium wrap-anywhere text-muted-foreground">{title}</h2>
  {@render children()}
</section>
