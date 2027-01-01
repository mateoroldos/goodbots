<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { attempt } from "#lib/attempt.ts";
  import { renameThread } from "#lib/threads/threads.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import Failure from "#lib/page/Failure.svelte";

  interface Props {
    threadId: string;
    title: string;
    onclose: () => void;
  }

  let { threadId, title, onclose }: Props = $props();

  // Its own form, which Kit drops with this piece: the errors it showed go too.
  const form = untrack(() => renameThread.for(threadId));

  // The title as it is now: one that changes while you type leaves your words alone.
  untrack(() => form.fields.title.set(title));

  let failure = $state<string>();
</script>

<form
  {...form.enhance(async (sending) => {
    failure = undefined;
    failure = await attempt(async () => {
      if (await sending.submit()) {
        onclose();
      }
    }, "Save again");
  })}
  class="flex min-w-0 flex-wrap items-center gap-2 py-2"
>
  <input {...form.fields.threadId.as("hidden", threadId)} />
  <Input
    {...form.fields.title.as("text")}
    class="w-56"
    aria-label="Title"
    required
    autofocus
    onkeydown={(event) => {
      if (event.key === "Escape" && !event.isComposing) {
        onclose();
      }
    }}
  />
  <WorkButton type="submit" size="sm" isWorking={form.pending > 0}>Save</WorkButton>
  <Button type="button" size="sm" variant="ghost" onclick={onclose}>Cancel</Button>
  <Failure why={failure} issues={form.fields.title.issues()} class="w-full" />
</form>
