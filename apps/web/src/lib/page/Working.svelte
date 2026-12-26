<script lang="ts">
  import { Spinner } from "@goodbots/ui/ui/spinner";
  import type { ClassValue } from "svelte/elements";

  let { class: className }: { class?: ClassValue } = $props();
</script>

<!-- Turns beside the words for what is under way, or in a button at work: they say it, so it isn't read aloud. -->
<Spinner
  aria-hidden="true"
  role="presentation"
  class={["size-3.5 shrink-0 motion-reduce:animate-none", className].join(" ")}
/>
