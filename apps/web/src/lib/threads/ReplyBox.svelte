<script lang="ts">
  import StopIcon from "phosphor-svelte/lib/StopIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { untrack } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";
  import MessageBox from "#lib/threads/MessageBox.svelte";
  import { conversation, stopThread } from "#lib/threads/threads.remote.ts";

  let { threadId }: { threadId: string } = $props();

  // Each thread keeps its own, so what you wrote here waits here. The page makes a new box for each thread.
  const { form, unsent } = untrack(() => unsentReply(threadId));

  const { agent, readOutside, working } = $derived(await conversation(threadId));

  let failure = $state<string>();

  $effect(() => {
    if (!working) {
      failure = undefined;
    }
  });

  /** Stop goes with the work, so the focus moves to where you go on. */
  async function stop() {
    failure = await attempt(() => stopThread(threadId), "Stop it again");

    if (failure === undefined) {
      form.element?.querySelector("textarea")?.focus();
    }
  }
</script>

<!-- The box hangs 16px outside the text, level with it by its padding. -->
<div class="mx-auto grid w-full max-w-184 grid-cols-1 gap-2 px-8 pb-6 max-md:px-3 max-md:pb-5">
  {#if readOutside}
    <p class="px-4 text-xs text-muted-foreground">{agent} read the web, and asks before sending.</p>
  {/if}
  {#if failure !== undefined}
    <p role="alert" class="px-4 text-sm text-destructive">{failure}</p>
  {/if}
  <MessageBox
    {form}
    draft={unsent}
    label="Message to {agent}"
    placeholder="Write to {agent}"
    beside={working ? stopping : undefined}
  >
    <input {...form.fields.threadId.as("hidden", threadId)} />
  </MessageBox>
</div>

{#snippet stopping()}
  <Button
    type="button"
    variant="outline"
    class="gap-1.5 rounded-full px-3 max-md:h-11 max-md:px-4"
    onclick={stop}><StopIcon weight="fill" aria-hidden="true" />Stop</Button
  >
{/snippet}
