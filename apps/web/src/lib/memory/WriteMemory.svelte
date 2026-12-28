<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { untrack } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import { writeMemory } from "#lib/memory/memory.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import { sendOnEnter } from "#lib/threads/send-on-enter.ts";

  /** Whose threads read it. Without one, every thread does. */
  let { projectId }: { projectId?: string | undefined } = $props();

  const form = untrack(() => writeMemory.for(projectId ?? "everywhere"));

  let failure = $state<string>();

  const canSave = $derived((form.fields.text.value() ?? "").trim() !== "");
</script>

<form
  {...form.enhance(async (sending) => {
    failure = await attempt(async () => {
      if (await sending.submit()) {
        form.fields.text.set("");
      }
    }, "Save it again");
  })}
  class="mt-2 grid gap-1"
>
  {#if projectId !== undefined}
    <input {...form.fields.projectId.as("hidden", projectId)} />
  {/if}
  <div
    class="flex items-center gap-2.5 rounded-xl border px-3.5 focus-within:border-ring dark:bg-input/30"
  >
    <PlusIcon aria-hidden="true" class="size-4 shrink-0 text-muted-foreground" />
    <textarea
      {...form.fields.text.as("text")}
      rows="1"
      maxlength="500"
      aria-label="Write something agents should know"
      placeholder="Write something agents should know"
      class="field-sizing-content min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 font-serif text-base leading-snug outline-none placeholder:font-sans placeholder:text-sm placeholder:text-muted-foreground max-sm:text-lg"
      onkeydown={(event) =>
        sendOnEnter(event, { form: event.currentTarget.form, canSend: canSave })}></textarea>
    {#if canSave}
      <WorkButton type="submit" size="sm" class="max-sm:h-11" isWorking={form.pending > 0}
        >Save</WorkButton
      >
    {/if}
  </div>
  <div role="alert" class="text-sm text-destructive empty:hidden">
    {#each form.fields.text.issues() ?? [] as issue (issue.message)}<p>{issue.message}</p>{/each}
    {#if failure !== undefined}<p>{failure}</p>{/if}
  </div>
</form>
