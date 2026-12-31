<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<!-- On a phone what it holds stays at the foot of the screen, by your thumb, over the page that fades out behind it.
     Wider than what is on the page, so no card seems to end in it. Taller than the screen, it scrolls too. `app.html` keeps what has the focus from under it. -->
<div
  data-dock
  class="max-sm:sticky max-sm:max-h-[calc(100dvh-3.5rem)] max-sm:overflow-y-auto max-sm:bottom-0 max-sm:z-10 max-sm:order-last max-sm:-mx-5 max-sm:mt-auto max-sm:-mb-6 max-sm:pointer-events-none max-sm:*:pointer-events-auto max-sm:bg-linear-to-b max-sm:from-transparent max-sm:to-background max-sm:to-[2.75rem] max-sm:px-3 max-sm:pt-12 max-sm:pb-foot-3"
>
  {@render children()}
</div>
