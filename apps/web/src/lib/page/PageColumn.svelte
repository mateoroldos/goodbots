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
    "group/page mx-auto flex w-full flex-1 flex-col gap-10 px-8 pt-10 pb-16 max-sm:gap-8 max-sm:px-5 max-sm:pt-4 max-sm:pb-6 max-sm:group-has-data-tabs/main:pt-6 max-sm:group-has-data-foot/main:pb-12 has-data-empty:justify-center has-data-empty:gap-2 has-data-empty:pb-40",
    isWide ? "max-w-272" : "max-w-191",
    // In the middle, unless what stands beside it needs the room.
    "lg:group-has-data-beside/main:mr-0 lg:group-has-data-beside/main:ml-[max(13rem,calc((100%-47.75rem)/2))] lg:group-has-data-beside/main:w-auto",
  ]}
>
  {@render children()}
</div>
