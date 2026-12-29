<script lang="ts">
  import type { ComponentProps } from "svelte";
  import { untrack } from "svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import ConnectModel from "#lib/models/ConnectModel.svelte";
  import ModelAnswer from "#lib/models/ModelAnswer.svelte";
  import { installModel } from "#lib/models/models.remote.ts";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";
  import type { Yours } from "#lib/threads/lines.ts";
  import { tryAgain } from "#lib/threads/threads.remote.ts";

  interface Props {
    threadId: string;
    /** Your message that got no answer. */
    unanswered: Yours | undefined;
    /** Whether you are writing in the thread's box, where Send is the main button then. */
    isWriting: boolean;
  }

  let { threadId, unanswered, isWriting }: Props = $props();

  // This thread's box, also for a check that ends once you are in another thread.
  const { form: reply, unsent } = untrack(() => unsentReply(threadId));

  let isInBox = $state(false);
  let answer = $state<ComponentProps<typeof ModelAnswer>>();

  // goodbots starts with a key in a new run, which counts as a change.
  afterActivity(() => [installModel()]);

  /** Has your message answered. One the agent began to answer goes back in the box, unless you are writing another. */
  async function goOn(given: ComponentProps<typeof ModelAnswer>) {
    answer = given;

    const isAnswering = await tryAgain(threadId);

    if (!isAnswering && !isWriting && unanswered !== undefined) {
      reply.fields.text.set(unanswered.text);
      unsent.files.all = unanswered.files
        .filter(({ isDeleted }) => !isDeleted)
        .map(({ id, name, note, picture }) => ({
          key: id,
          id,
          name,
          note,
          isPicture: picture !== undefined,
        }));
      isInBox = true;
    }

    reply.element?.querySelector("textarea")?.focus();
  }
</script>

<!-- Where the answer would be, when no model could give one. -->
<div role="status" class="grid grid-cols-1 gap-1 empty:hidden">
  {#if answer}
    <ModelAnswer {...answer} />
    {#if isInBox && isWriting}
      <p class="text-sm text-muted-foreground">Your message is in the box, to send again.</p>
    {/if}
  {/if}
</div>

{#if !answer}
  <ConnectModel id={threadId} variant={isWriting ? "outline" : "default"} onanswered={goOn} />
{/if}
