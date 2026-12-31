<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import type { Snippet } from "svelte";

  let { onclick, children }: { onclick: () => void; children: Snippet } = $props();
</script>

<!-- Where a part of the Board is, or would be. -->
<button
  data-add
  type="button"
  class="flex w-fit items-center gap-1.5 rounded-sm py-1.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11"
  {onclick}><PlusIcon aria-hidden="true" class="size-3.5" />{@render children()}</button
>
