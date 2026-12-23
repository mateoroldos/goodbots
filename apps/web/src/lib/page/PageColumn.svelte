<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();
</script>

<!-- 700px of text, with the space beside it. -->
<div
  class="mx-auto flex w-full max-w-191 flex-1 flex-col gap-10 px-8 py-16 max-sm:gap-8 max-sm:px-5 max-sm:pt-3 max-sm:pb-6"
>
  {@render children()}
</div>
