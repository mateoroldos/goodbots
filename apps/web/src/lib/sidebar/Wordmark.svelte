<script lang="ts">
  import christmas from "@goodbots/ui/brand/wordmark-christmas.svg?raw";
  import official from "@goodbots/ui/brand/wordmark.svg?raw";

  // The drawing is 26 units tall, and a unit is a pixel of its art.
  const drawing = "[&>svg]:h-6.5 [&>svg]:w-auto";
</script>

<!-- Both are there, and the reader's date shows one before first paint. Inline, so the letters take the text's colour. -->
<!-- eslint-disable svelte/no-at-html-tags -- our own drawings -->
<span class="sr-only">goodbots</span>
<span aria-hidden="true" class={["christmas:hidden", drawing]}>{@html official}</span>
<span aria-hidden="true" class={["hidden christmas:inline", drawing]}>{@html christmas}</span>
