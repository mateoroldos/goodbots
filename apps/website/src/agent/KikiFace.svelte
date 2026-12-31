<script lang="ts">
  import FaceDrawing from "@goodbots/face/FaceDrawing.svelte";

  let { class: className }: { class?: string } = $props();
</script>

<!-- The agent of the trailer, which works beside the visitor's own in the pictures. -->
<FaceDrawing
  face={{
    kind: "robot",
    head: "mohawk",
    clothes: "suit",
    skin: "steel",
    tee: "white",
    background: "orange",
  }}
  class={className}
/>
