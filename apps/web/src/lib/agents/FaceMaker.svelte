<script lang="ts">
  import type { Face } from "@goodbots/domain/face";
  import { Button } from "@goodbots/ui/ui/button";
  import { Dialog, DialogContent } from "@goodbots/ui/ui/dialog";
  import { inWords, shuffled } from "#lib/agents/face-choices.ts";
  import FaceDrawing from "#lib/agents/FaceDrawing.svelte";
  import FacePicker from "#lib/agents/FacePicker.svelte";

  let { face = $bindable() }: { face: Face } = $props();

  let isOpen = $state(false);
</script>

<div
  class="grid grid-cols-2 gap-2.5 self-start max-sm:grid-cols-[7rem_1fr] max-sm:gap-x-4 max-sm:gap-y-2"
>
  <FaceDrawing
    {face}
    class="col-span-2 aspect-square size-auto w-full rounded-xl max-sm:col-span-1 max-sm:row-span-2 sm:[image-rendering:pixelated]"
  />
  <p role="status" class="sr-only">Its face: {inWords(face)}</p>
  <Button
    variant="outline"
    class="max-sm:h-11 max-sm:self-end"
    aria-label="Shuffle its face"
    onclick={() => (face = shuffled())}>Shuffle</Button
  >
  <Button
    variant="outline"
    class="max-sm:h-11"
    aria-label="Change its face"
    aria-haspopup="dialog"
    onclick={() => (isOpen = true)}>Change</Button
  >
</div>

<!-- Enters at 200ms and leaves at 150ms, easing out; reduced motion keeps the fade and drops the zoom. -->
<Dialog bind:open={isOpen}>
  <DialogContent
    showCloseButton={false}
    class="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100 max-sm:p-4 sm:max-w-190"
  >
    <FacePicker
      start={face}
      onuse={(chosen) => {
        face = chosen;
        isOpen = false;
      }}
    />
  </DialogContent>
</Dialog>
