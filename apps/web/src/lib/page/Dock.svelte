<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<!-- On a phone what it holds stays at the foot of the screen, by your thumb, over the page that scrolls behind it.
     Taller than the screen, it scrolls too. -->
<div
  class="max-sm:sticky max-sm:max-h-[calc(100dvh-3.5rem)] max-sm:overflow-y-auto max-sm:bottom-0 max-sm:z-10 max-sm:order-last max-sm:-mx-5 max-sm:mt-auto max-sm:-mb-6 max-sm:bg-background max-sm:px-5 max-sm:pb-3"
>
  {@render children()}
</div>
