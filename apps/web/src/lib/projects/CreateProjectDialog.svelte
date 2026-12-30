<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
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
  import { SidebarGroupAction } from "@goodbots/ui/ui/sidebar";
  import { attempt } from "#lib/attempt.ts";
  import { createProject } from "#lib/projects/projects.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import { unsentFirst } from "#lib/threads/drafts.svelte.ts";
  import { isTouch } from "#lib/threads/send-on-enter.ts";

  let open = $state(false);
  let navigated = false;
  let failure = $state<string>();

  // The form redirects to the new project; the dialog lives in the layout, so it empties and closes itself.
  afterNavigate(() => {
    createProject.element?.reset();
    navigated = open;
    open = false;
  });
</script>

<!-- A dialog you dismiss forgets what you typed too, and the errors it showed. -->
<Dialog
  bind:open
  onOpenChange={(isOpen) => {
    if (!isOpen) {
      createProject.element?.reset();
      failure = undefined;
    }
  }}
>
  <DialogTrigger>
    {#snippet child({ props })}
      <SidebarGroupAction {...props} title="Create project"
        ><PlusIcon aria-hidden="true" /><span class="sr-only">Create project</span
        ></SidebarGroupAction
      >
    {/snippet}
  </DialogTrigger>

  <!-- Enters at 200ms and leaves at 150ms, easing out; reduced motion keeps the fade and drops the zoom. -->
  <DialogContent
    showCloseButton={false}
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
    onCloseAutoFocus={(event) => {
      // After landing on the new project, you write what it is for, instead of returning to the +. On a phone you see its
      // page first, which the keyboard would cover.
      if (navigated) {
        event.preventDefault();

        if (!isTouch()) {
          unsentFirst(page.params.projectId).form.element?.querySelector("textarea")?.focus();
        }
      }

      navigated = false;
    }}
  >
    <form
      {...createProject.enhance(async (sending) => {
        failure = await attempt(() => sending.submit(), "Create it again");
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
        <div id="project-title-issues" role="alert" class="empty:hidden">
          {#each createProject.fields.title.issues() as issue (issue.message)}
            <p class="text-sm text-destructive">{issue.message}</p>
          {/each}
          {#if failure !== undefined}
            <p class="text-sm text-destructive">{failure}</p>
          {/if}
        </div>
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
