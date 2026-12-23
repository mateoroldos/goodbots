<script lang="ts">
  import type { Face } from "@goodbots/domain/face";
  import { cn } from "@goodbots/ui/utils.js";
  import { drawingOf } from "./face-layers.ts";

  interface Props {
    face: Face;
    /** Leaves its background to the place it stands in. */
    isBare?: boolean;
    class?: string | undefined;
  }

  let { face, isBare = false, class: className }: Props = $props();

  const id = $props.id();

  const { background, tints, images } = $derived(drawingOf(face));
</script>

<!-- Smoothed, as leaving out whole pixels breaks its outline. A place larger than the art's 128 pixels asks for
     `image-rendering: pixelated`. -->
<svg
  aria-hidden="true"
  viewBox="0 0 128 128"
  class={cn("size-4 shrink-0 rounded-[4px]", className)}
>
  {#each Object.entries(tints) as [name, values] (name)}
    <filter id="{id}-{name}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
      <feColorMatrix {values} />
    </filter>
  {/each}
  {#if !isBare}<rect width="128" height="128" fill={background} />{/if}
  {#each images as { name, href, tint } (name)}
    <image {href} width="128" height="128" filter={tint && `url(#${id}-${tint})`} />
  {/each}
</svg>
