<script lang="ts">
  import FaceDrawing from "@goodbots/face/FaceDrawing.svelte";
  import { yours } from "./yours.svelte.ts";

  let { class: className }: { class?: string } = $props();
</script>

<FaceDrawing face={yours.face} class={className} />
