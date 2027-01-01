<script lang="ts">
  import PageTitle from "#lib/page/PageTitle.svelte";
  import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
  } from "@goodbots/ui/ui/message-scroller";
  import { untrack } from "svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { agentShown } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import AgentCard from "#lib/agents/AgentCard.svelte";
  import BrokenFiles from "#lib/agents/BrokenFiles.svelte";
  import ApprovalInThread from "#lib/approvals/ApprovalInThread.svelte";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { Decisions } from "#lib/approvals/decisions.svelte.ts";
  import { isUndecided } from "#lib/approvals/standing.ts";
  import { listLinks } from "#lib/links/links.remote.ts";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import { listChanged } from "#lib/schedules/schedules.remote.ts";
  import { listTasks } from "#lib/tasks/tasks.remote.ts";
  import type { ToolLine } from "#lib/threads/lines.ts";
  import { agentPanel, hasRoomBeside } from "#lib/threads/agent-panel.ts";
  import { lastFollowed } from "#lib/threads/last-followed.ts";
  import { conversation } from "#lib/threads/threads.remote.ts";
  import { afterRevision } from "#lib/threads/after-revision.svelte.ts";
  import ConnectInThread from "#lib/threads/ConnectInThread.svelte";
  import InView from "#lib/threads/InView.svelte";
  import ReplyBox from "#lib/threads/ReplyBox.svelte";
  import ThreadHeader from "#lib/threads/ThreadHeader.svelte";
  import ThreadLine from "#lib/threads/ThreadLine.svelte";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";

  let { threadId }: { threadId: string } = $props();

  const thread = $derived(await conversation(threadId));

  // Live, over the tab's one connection: each thread's revision, and the reply its agent is writing.
  const followed = $derived(await lastFollowed());

  // A change from anywhere, this tab or another.
  afterRevision(
    () => ({ run: followed.run, count: followed.revisions[threadId] ?? 0 }),
    () => thread.revision,
    () => void conversation(threadId).refresh(),
  );

  const isGone = $derived(thread.agentIsGone);
  const hasFiles = $derived(thread.hasFiles);

  // Until its agent's file is one goodbots can read again.
  afterActivity(() => (isGone ? [conversation(threadId)] : []));

  // One you delete in another tab goes here too.
  afterActivity(() => (hasFiles ? [conversation(threadId)] : []));

  // On its own, so what follows is read again for another project only, not each time the thread is.
  const projectId = $derived(thread.project?.id);

  // What its agent remembers, and the schedules and the Board it changes, show under the turn that did.
  afterActivity(() => [
    listMemories(),
    listChanged(),
    ...(projectId ? [listTasks(projectId), listLinks(projectId)] : []),
  ]);

  // The draft can go before the stored reply shows. A turn's row keeps its last draft until then, instead of falling
  // back to "thinking".
  let last: (typeof followed.drafts)[string] | undefined;

  const shown = $derived.by(() => {
    last = followed.drafts[threadId] ?? last;

    return last;
  });

  const decisions = new Decisions();

  const waiting = $derived((await waitingOnYou()).filter(({ thread }) => thread?.id === threadId));

  // Every approval that waited here while you looked, so one decided somewhere else can say so.
  let seen: ReadonlyArray<WaitingApproval> = [];

  const approvals = $derived.by(() => {
    seen = [...seen.filter(({ id }) => waiting.every((other) => other.id !== id)), ...waiting];

    return seen.map((approval) => ({
      id: approval.id,
      approval,
      standing: decisions.standing(approval.id, waiting.includes(approval)),
    }));
  });

  // Oldest first, as their calls stand in the reply: an id holds when it was made.
  const open = $derived(
    approvals
      .filter(({ standing }) => isUndecided(standing))
      .toSorted((one, other) => (one.id < other.id ? -1 : 1)),
  );

  const { agents } = $derived(await listAgents());

  /** Keeps the text clear of the agent beside it. */
  const besideAgent = "xl:not-in-data-[agent-panel=closed]:pr-70";

  const lastOfYours = $derived(thread.lines.findLast((line) => line.kind === "yours"));

  const { unsent } = untrack(() => unsentReply(threadId));

  const isWriting = $derived(!unsent.isEmpty);
</script>

<PageTitle title={thread.title} />

<!-- Its messages scroll between its header and its box. -->
<div class="relative flex h-dvh flex-col">
  <ThreadHeader {threadId} />

  <!-- Where there is room beside the text, unless you closed it. Without the room, its name in the header opens it. -->
  <aside
    aria-label="About {thread.agent}"
    class="absolute top-15 right-4 z-30 max-h-[calc(100%-5rem)] w-66 overflow-y-auto overscroll-contain rounded-xl border bg-card max-xl:hidden in-data-[agent-panel=closed]:hidden"
  >
    <!-- Out of sight it reads nothing. -->
    {#if hasRoomBeside.current && agentPanel.isOpen}
      <AgentCard
        agent={{ ...agentShown(agents, thread.agentId), id: thread.agentId }}
        {projectId}
      />
    {/if}
  </aside>

  <!-- Following the end would push the first card out of sight. -->
  <MessageScrollerProvider autoScroll={open.length === 0}>
    <MessageScroller class="flex-1">
      <MessageScrollerViewport aria-label="Messages" class={besideAgent}>
        <!-- 640px of text, with the space beside it. -->
        <MessageScrollerContent
          class="mx-auto w-full max-w-176 gap-6.5 px-8 py-7 max-md:gap-5 max-md:px-5 max-md:py-3"
        >
          {#each thread.lines as line (line.id)}
            <!-- Your message anchors its turn at the reading line; the reply grows below it. One sent while a card
              waits doesn't, as the card stands above it.
              An item cuts what reaches past it, so it leaves room for a focus ring. One that isn't a reply is
              measured as it appears: guessed too tall, your message would stand off the line until the reply starts. -->
            <MessageScrollerItem
              messageId={line.id}
              scrollAnchor={line.kind === "yours" && open.length === 0}
              class={["-m-1 p-1", !("tools" in line) && "[content-visibility:visible]"]}
            >
              <ThreadLine
                {threadId}
                {line}
                agent={thread.agent}
                draft={"tools" in line && shown?.turnId === line.turnId ? shown : undefined}
                {asking}
              />
            </MessageScrollerItem>
          {:else}
            <p class="text-sm text-muted-foreground">
              Say what you need. {thread.agent} answers here.
            </p>
          {/each}
          {#if thread.needsModel}
            <ConnectInThread {threadId} unanswered={lastOfYours} {isWriting} />
          {/if}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton
        class="xl:not-in-data-[agent-panel=closed]:inset-s-[calc(50%-8.75rem)]"
      />
    </MessageScroller>
  </MessageScrollerProvider>

  <div class={besideAgent}>
    <div class="mx-auto w-full max-w-176 px-8 has-[p]:pb-3 max-md:px-5">
      <BrokenFiles agentId={thread.agentId} />
    </div>

    <ReplyBox {threadId} isWaiting={open.length > 0} />
  </div>
</div>

{#snippet asking({ call, id: callId }: ToolLine)}
  {@const found = approvals.find(({ approval }) => approval.callId === callId)}
  {@const above = open.filter(({ id }) => found !== undefined && id < found.id)}
  <!-- None waits yet for a moment, when the thread is read before what waits on you. -->
  {#if found || waiting.length > 0}
    <InView isWanted={found !== undefined && isUndecided(found.standing) && above.length === 0}>
      <ApprovalInThread
        {call}
        approval={found?.approval}
        standing={found?.standing}
        isFirst={!isWriting && above.length === 0}
        isLast={open.length === 0}
        ondecide={(decision) => found && void decisions.decide(found.id, decision)}
      />
    </InView>
  {/if}
{/snippet}
