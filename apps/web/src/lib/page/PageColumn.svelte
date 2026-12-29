<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    /** 1024px instead, for a page of a project, under its tabs. */
    isWide?: boolean;
    children: Snippet;
  }

  let { isWide = false, children }: Props = $props();
</script>

<!-- 700px of text, with the space beside it. An `EmptyScreen` alone on the page stands in the middle, a little above it. -->
<div
  class={[
    "group/page mx-auto flex w-full flex-1 flex-col gap-10 px-8 pb-16 max-sm:gap-8 max-sm:px-5 max-sm:pb-6 has-data-empty:justify-center has-data-empty:gap-2 has-data-empty:pb-40",
    isWide ? "max-w-272 pt-12 max-sm:pt-8" : "max-w-191 pt-16 max-sm:pt-3",
  ]}
>
  {@render children()}
</div>
