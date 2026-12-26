<script lang="ts">
  import { Predicate } from "effect";
  import { untrack } from "svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import ConnectModel from "#lib/models/ConnectModel.svelte";
  import ModelAnswer from "#lib/models/ModelAnswer.svelte";
  import { checkModel, installModel } from "#lib/models/models.remote.ts";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";
  import { tryAgain } from "#lib/threads/threads.remote.ts";

  interface Props {
    threadId: string;
    /** Your message that got no answer. */
    unanswered: string;
    /** Whether you are writing in the thread's box, where Send is the main button then. */
    isWriting: boolean;
  }

  let { threadId, unanswered, isWriting }: Props = $props();

  const form = $derived(checkModel.for(threadId));

  // This thread's box, also for a check that ends once you are in another thread.
  const reply = untrack(() => unsentReply(threadId).form);

  let isInBox = $state(false);

  // goodbots starts with a key in a new run, which counts as a change.
  afterActivity(() => [installModel()]);

  /** Has your message answered. One the agent began to answer goes back in the box, unless you are writing another. */
  async function goOn() {
    const isAnswering = await tryAgain(threadId);

    if (!isAnswering && !isWriting) {
      reply.fields.text.set(unanswered);
      isInBox = true;
    }

    reply.element?.querySelector("textarea")?.focus();
  }
</script>

<!-- Where the answer would be, when no model could give one. -->
<div role="status" class="grid grid-cols-1 gap-1 empty:hidden">
  {#if Predicate.isTagged(form.result, "Answered")}
    <ModelAnswer {...form.result} />
    {#if isInBox && isWriting}
      <p class="text-sm text-muted-foreground">Your message is in the box, to send again.</p>
    {/if}
  {/if}
</div>

{#if !Predicate.isTagged(form.result, "Answered")}
  <ConnectModel {form} variant={isWriting ? "outline" : "default"} onanswered={goOn} />
{/if}
