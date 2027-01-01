<script lang="ts">
  import Failure from "#lib/page/Failure.svelte";
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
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
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { attempt } from "#lib/attempt.ts";
  import { createProject } from "#lib/projects/projects.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import { unsentFirst } from "#lib/threads/drafts.svelte.ts";
  import { isTouch } from "#lib/threads/send-on-enter.ts";
  import type { ComponentProps } from "svelte";

  /** What opens it. */
  let { trigger }: { trigger: Required<ComponentProps<typeof DialogTrigger>>["child"] } = $props();

  let open = $state(false);
  let navigated = false;
  let failure = $state<string>();

  /** On the new project's page you write what it is for. On a phone you see the page first, which the keyboard would cover. */
  function writeFirst() {
    if (!isTouch()) {
      unsentFirst(page.params.projectId).form.element?.querySelector("textarea")?.focus();
    }
  }

  // The form redirects to the new project. In the sidebar the dialog is still there then, so it closes itself.
  afterNavigate(() => {
    createProject.element?.reset();
    navigated = open;
    open = false;
  });
</script>

<!-- It opens empty: Kit keeps what you typed, also once the page it was in is gone. One you dismiss forgets the errors it
     showed too. -->
<Dialog
  bind:open
  onOpenChange={(isOpen) => {
    if (isOpen) {
      createProject.fields.title.set("");
    } else {
      createProject.element?.reset();
      failure = undefined;
    }
  }}
>
  <DialogTrigger child={trigger} />

  <!-- Enters at 200ms and leaves at 150ms, easing out; reduced motion keeps the fade and drops the zoom. -->
  <DialogContent
    showCloseButton={false}
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
    onCloseAutoFocus={(event) => {
      // Instead of returning to what opened it.
      if (navigated) {
        event.preventDefault();
        writeFirst();
      }

      navigated = false;
    }}
  >
    <form
      {...createProject.enhance(async (sending) => {
        failure = undefined;
        failure = await attempt(async () => {
          if (await sending.submit()) {
            // On a page of its own, the dialog is gone with that page by now.
            writeFirst();
          }
        }, "Create it again");
      })}
      class="grid gap-4"
    >
      <DialogHeader>
        <DialogTitle>Create project</DialogTitle>
        <DialogDescription>A goal to hand to agents. They keep its status.</DialogDescription>
      </DialogHeader>

      <div class="grid gap-2">
        <Label for="project-title">Title</Label>
        <Input
          id="project-title"
          {...createProject.fields.title.as("text")}
          placeholder="Trip to Rio"
          required
          aria-describedby="project-title-issues"
        />
        <Failure
          id="project-title-issues"
          why={failure}
          issues={createProject.fields.title.issues()}
        />
      </div>

      <DialogFooter>
        <DialogClose>
          {#snippet child({ props })}
            <Button variant="outline" {...props}>Cancel</Button>
          {/snippet}
        </DialogClose>
        <WorkButton type="submit" isWorking={createProject.pending > 0}>Create project</WorkButton>
      </DialogFooter>
    </form>
  </DialogContent>
</Dialog>
