<script lang="ts">
  import StopIcon from "phosphor-svelte/lib/StopIcon";
  import { untrack } from "svelte";
  import { afterTries } from "#lib/activity/after-activity.svelte.ts";
  import { attempt } from "#lib/attempt.ts";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import { agentShown } from "#lib/agents/agent-name.ts";
  import { listAgents, toolProblems } from "#lib/agents/agents.remote.ts";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";
  import MessageBox from "#lib/threads/MessageBox.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { conversation, stopThread } from "#lib/threads/threads.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import Failure from "#lib/page/Failure.svelte";

  interface Props {
    threadId: string;
    /** Whether calls of its agent wait on you. */
    isWaiting: boolean;
  }

  let { threadId, isWaiting }: Props = $props();

  // Each thread keeps its own, so what you wrote here waits here. The page makes a new box for each thread.
  const { form, unsent } = untrack(() => unsentReply(threadId));

  const { agent, agentId, working } = $derived(await conversation(threadId));

  const { agents } = $derived(await listAgents());

  // Read with `current`: a connection slow to answer would hold up the thread.
  const problems = $derived(toolProblems(agentId));

  // Nothing is broken where goodbots left tools out for a limit of its own.
  const broken = $derived((problems.current ?? []).filter(({ isLimit }) => !isLimit));

  afterTries(() => [problems]);

  // A turn reads goodbots.yaml and its secrets again.
  $effect(() => {
    void working;

    untrack(() => {
      if (problems.ready) {
        void problems.refresh();
      }
    });
  });

  let failure = $state<string>();
  let isStopping = $state(false);

  $effect(() => {
    if (!working) {
      failure = undefined;
    }
  });

  /** Stop goes with the work, so the focus moves to where you go on. */
  async function stop() {
    isStopping = true;
    failure = undefined;
    failure = await attempt(() => stopThread(threadId), "Stop it again");
    isStopping = false;

    if (failure === undefined) {
      form.element?.querySelector("textarea")?.focus();
    }
  }

  /** How many messages you sent while calls wait. They show above the cards, which can be out of sight. */
  let sent = $state(0);

  $effect(() => {
    if (!isWaiting) {
      sent = 0;
    }
  });
</script>

<!-- The box hangs 16px outside the text, level with it by its padding. -->
<div
  data-foot
  class="mx-auto grid w-full max-w-184 grid-cols-1 gap-2 px-8 pb-6 max-md:px-3 max-md:pb-foot-5"
>
  <div role="status" class="empty:hidden">
    {#if broken.length > 0}
      <ul
        aria-label="What {agent} works without"
        class="grid gap-1 px-4 text-xs wrap-anywhere text-muted-foreground"
      >
        {#each broken as { about, why, fix }, at (at)}
          <li>
            <span class="font-medium text-foreground">{about}</span>
            <ProblemText {why} {fix} />
          </li>
        {/each}
      </ul>
    {/if}
  </div>
  {#if sent > 0 && isWaiting}
    <p role="status" class="px-4 text-xs wrap-anywhere text-muted-foreground">
      {sent === 1 ? "Sent" : `${sent} messages sent`}. {agent} reads {sent === 1 ? "it" : "them"} once
      you decide.
    </p>
  {/if}
  <Failure why={failure} class="px-4" />
  <MessageBox
    {form}
    draft={unsent}
    {agentId}
    label="Message to {agent}"
    placeholder="Write to {agent}"
    before={face}
    beside={working ? stopping : undefined}
    onsent={() => {
      if (isWaiting) {
        sent += 1;
      }
    }}
  >
    <input {...form.fields.threadId.as("hidden", threadId)} />
  </MessageBox>
</div>

{#snippet face()}
  <span class="pr-0.5 pl-1.5"><AgentFace agent={agentShown(agents, agentId)} /></span>
{/snippet}

{#snippet stopping()}
  <WorkButton
    variant="outline"
    class="gap-1.5 rounded-full px-3 max-md:px-4"
    isWorking={isStopping}
    onclick={stop}><StopIcon weight="fill" aria-hidden="true" />Stop</WorkButton
  >
{/snippet}
