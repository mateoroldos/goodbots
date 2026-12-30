<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { untrack } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import type { TaskView } from "#lib/tasks/tasks.remote.ts";
  import { addTask } from "#lib/tasks/tasks.remote.ts";

  interface Props {
    projectId: string;
    /** Runs with the id of each you add. */
    onadd: (taskId: TaskView["id"]) => void;
    onclose: () => void;
  }

  let { projectId, onadd, onclose }: Props = $props();

  // Its own form, which Kit drops with this piece: what it showed goes too.
  const form = untrack(() => addTask.for(projectId));

  let failure = $state<string>();
  let input = $state<HTMLElement | null>(null);
</script>

<!-- It stays once it added one, as a list is written in one go. -->
<form
  {...form.enhance(async (sending) => {
    failure = await attempt(async () => {
      const sent = form.fields.title.value();

      if (await sending.submit()) {
        if (form.result !== undefined) {
          onadd(form.result);
        }

        // Unless you wrote the next one meanwhile.
        if (form.fields.title.value() === sent) {
          form.fields.title.set("");
        }

        input?.focus();
      }
    }, "Add it again");
  })}
  class="grid gap-2 py-2"
>
  <input {...form.fields.projectId.as("hidden", projectId)} />
  <div class="flex flex-wrap gap-2">
    <Input
      {...form.fields.title.as("text")}
      bind:ref={input}
      {@attach (input) => input.focus()}
      autocomplete="off"
      aria-label="What there is to do"
      placeholder="What there is to do"
      class="flex-1 basis-56 max-sm:h-11"
      onkeydown={(event) => {
        if (event.key === "Escape" && !event.isComposing) {
          onclose();
        }
      }}
    />
    <div class="flex gap-1">
      <WorkButton type="submit" class="max-sm:h-11" isWorking={form.pending > 0}
        >Add task</WorkButton
      >
      <Button variant="ghost" class="max-sm:h-11" onclick={onclose}>Close</Button>
    </div>
  </div>
  <div role="alert" class="text-sm text-destructive empty:hidden">
    {#each form.fields.allIssues() ?? [] as issue (issue.message)}<p>{issue.message}</p>{/each}
    {#if failure !== undefined}<p>{failure}</p>{/if}
  </div>
</form>
