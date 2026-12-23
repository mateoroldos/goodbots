<script lang="ts">
  import { Dialog, DialogContent } from "@goodbots/ui/ui/dialog";
  import FacePicker from "@goodbots/face/FacePicker.svelte";
  import { yours } from "./yours.svelte.ts";

  let { open = $bindable(false) }: { open?: boolean } = $props();
</script>

<Dialog bind:open>
  <DialogContent
    showCloseButton={false}
    class="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100 max-sm:p-4 sm:max-w-190"
  >
    <FacePicker
      start={yours.face}
      onuse={(chosen) => {
        yours.face = chosen;
        open = false;
      }}
    />
  </DialogContent>
</Dialog>
