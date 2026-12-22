<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import {
    useMessageScroller,
    useMessageScrollerScrollable,
  } from "@goodbots/ui/ui/message-scroller";

  interface Props {
    /** Whether to bring it into view as it appears. */
    isWanted: boolean;
    children: Snippet;
  }

  let { isWanted, children }: Props = $props();

  let box = $state<HTMLElement>();

  const { scrollToEnd } = useMessageScroller();

  // Someone who reads further up stays there.
  const isAtEnd = !useMessageScrollerScrollable().end;

  function show() {
    const place = box?.getBoundingClientRect();
    const view = box?.closest("[data-slot=message-scroller-viewport]")?.getBoundingClientRect();

    if (place && view && (place.top < view.top || place.bottom > view.bottom)) {
      scrollToEnd();
      box?.scrollIntoView({ block: "start" });
    }
  }

  onMount(() => {
    if (!isWanted || !isAtEnd) {
      return;
    }

    // The scroller places a row that grew in the next frame, so this waits for the one after.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(show);
    });

    return () => cancelAnimationFrame(frame);
  });
</script>

<div bind:this={box} class="scroll-mt-4">
  {@render children()}
</div>
