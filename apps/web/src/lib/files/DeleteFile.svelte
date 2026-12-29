<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
  } from "@goodbots/ui/ui/dialog";
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";
  import { action } from "#lib/action.svelte.ts";
  import { deleteFile } from "#lib/files/files.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    file: { readonly id: string; readonly name: string };
    /** How the button that opens it looks, and what is on it. */
    class: ClassValue;
    children: Snippet;
    /** Runs as you say yes, for a list to keep its row. */
    ondelete?: () => void;
    /** Runs once the file is gone, and that button may be too. */
    ondeleted: () => void;
  }

  let { file, class: className, children, ondelete, ondeleted }: Props = $props();

  let isOpen = $state(false);
  let isDone = false;

  const deleting = action(async () => {
    ondelete?.();
    await deleteFile(file.id);

    isDone = true;
    isOpen = false;
  }, "Delete it again");
</script>

<Dialog bind:open={isOpen} onOpenChange={deleting.clear}>
  <DialogTrigger class={className} aria-label="Delete {file.name}" title="Delete">
    {@render children()}
  </DialogTrigger>
  <DialogContent
    showCloseButton={false}
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
    onCloseAutoFocus={(event) => {
      if (isDone) {
        event.preventDefault();
        ondeleted();
      }
    }}
  >
    <DialogHeader>
      <DialogTitle class="leading-snug wrap-anywhere">Delete {file.name} forever?</DialogTitle>
      <DialogDescription>
        goodbots deletes the file and the text it took from it. Your messages stay, with the words
        of a voice note, and so do the file’s name and what your agent wrote or remembered of it.
        This can’t be undone.
      </DialogDescription>
    </DialogHeader>
    {#if deleting.failure !== undefined}
      <p role="alert" class="text-sm text-destructive">{deleting.failure}</p>
    {/if}
    <DialogFooter>
      <DialogClose>
        {#snippet child({ props })}
          <Button variant="outline" {...props}>Cancel</Button>
        {/snippet}
      </DialogClose>
      <WorkButton variant="destructive" isWorking={deleting.isWorking} onclick={deleting.run}
        >Delete forever</WorkButton
      >
    </DialogFooter>
  </DialogContent>
</Dialog>
