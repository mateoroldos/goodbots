<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { untrack } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import type { TaskView } from "#lib/tasks/tasks.remote.ts";
  import { renameTask } from "#lib/tasks/tasks.remote.ts";

  interface Props {
    task: TaskView;
    onremove: () => void;
    onclose: () => void;
  }

  let { task, onremove, onclose }: Props = $props();

  // Its own form, which Kit drops with this piece: what it showed goes too.
  const form = untrack(() => renameTask.for(task.id));

  // As it was then: an agent can rename it while you write.
  const { title } = untrack(() => task);

  form.fields.title.set(title);

  let failure = $state<string>();
</script>

<form
  {...form.enhance(async (sending) => {
    failure = await attempt(async () => {
      // Saving it as it was changes nothing, and keeps the outside text behind it.
      if (form.fields.title.value() === title || (await sending.submit())) {
        onclose();
      }
    }, "Save it again");
  })}
  class="grid w-full gap-2 py-1"
>
  <input {...form.fields.taskId.as("hidden", task.id)} />
  <Input
    {...form.fields.title.as("text")}
    {@attach (input) => input.focus()}
    autocomplete="off"
    aria-label="What there is to do"
    class="max-sm:h-11"
    onkeydown={(event) => {
      if (event.key === "Escape" && !event.isComposing) {
        onclose();
      }
    }}
  />
  <div role="alert" class="text-sm text-destructive empty:hidden">
    {#each form.fields.allIssues() ?? [] as issue (issue.message)}<p>{issue.message}</p>{/each}
    {#if failure !== undefined}<p>{failure}</p>{/if}
  </div>
  <div class="flex flex-wrap gap-1">
    <WorkButton type="submit" size="sm" class="max-sm:h-11" isWorking={form.pending > 0}
      >Save</WorkButton
    >
    <Button size="sm" variant="ghost" class="max-sm:h-11" onclick={onclose}>Cancel</Button>
    <Button size="sm" variant="ghost" class="ml-auto max-sm:h-11" onclick={onremove}>Remove</Button>
  </div>
</form>
