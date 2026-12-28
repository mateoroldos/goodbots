<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import { untrack } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import type { MemoryView } from "#lib/memory/memory.remote.ts";
  import { editMemory } from "#lib/memory/memory.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import { sendOnEnter } from "#lib/threads/send-on-enter.ts";

  interface Props {
    memory: MemoryView;
    /** It was forgotten while you wrote. */
    isForgotten: boolean;
    onforget: () => void;
    onclose: () => void;
  }

  let { memory, isForgotten, onforget, onclose }: Props = $props();

  // Its own form, which Kit drops with this piece: the errors it showed go too.
  const form = untrack(() => editMemory.for(memory.id));

  // The text as it is now: one that changes while you type leaves your words alone.
  const was = untrack(() => memory.text);

  form.fields.text.set(was);

  let failure = $state<string>();

  const text = $derived((form.fields.text.value() ?? "").trim());
</script>

<form
  {...form.enhance(async (sending) => {
    // The same words change nothing, unless saving them makes it yours or brings it back, as the form says.
    if (text === was && memory.outside === undefined && !isForgotten) {
      onclose();

      return;
    }

    failure = await attempt(async () => {
      if (await sending.submit()) {
        onclose();
      }
    }, "Save it again");
  })}
  class="grid w-full gap-2 py-1"
>
  <input {...form.fields.memoryId.as("hidden", memory.id)} />
  <Textarea
    {...form.fields.text.as("text")}
    rows={1}
    maxlength={500}
    autofocus
    aria-label="What agents should know"
    class="min-h-10 resize-none bg-background px-3 py-2 font-serif text-base leading-snug max-sm:text-lg md:text-base dark:bg-background"
    onkeydown={(event) => {
      if (event.key === "Escape" && !event.isComposing) {
        onclose();
      }

      sendOnEnter(event, { form: event.currentTarget.form, canSend: text !== "" });
    }}
  />
  {#if memory.outside}
    <p class="text-sm text-outside-foreground">
      Once you save it, it’s yours: agents follow it like anything you tell them.
    </p>
  {/if}
  <p role="status" class="text-sm text-muted-foreground empty:hidden">
    {#if isForgotten}This was forgotten while you wrote. Save brings it back.{/if}
  </p>
  <div role="alert" class="text-sm text-destructive empty:hidden in-data-marked:text-foreground">
    {#each form.fields.text.issues() ?? [] as issue (issue.message)}<p>{issue.message}</p>{/each}
    {#if failure !== undefined}<p>{failure}</p>{/if}
  </div>
  <div class="flex gap-1">
    <WorkButton type="submit" size="sm" class="max-sm:h-11" isWorking={form.pending > 0}
      >Save</WorkButton
    >
    <Button size="sm" variant="ghost" class="max-sm:h-11" onclick={onclose}>Cancel</Button>
    {#if !isForgotten}
      <Button size="sm" variant="ghost" class="ml-auto max-sm:h-11" onclick={onforget}
        >Forget</Button
      >
    {/if}
  </div>
</form>
