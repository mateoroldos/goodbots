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
  import ApprovalInThread from "#lib/approvals/ApprovalInThread.svelte";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { Decisions } from "#lib/approvals/decisions.svelte.ts";
  import { isUndecided, placeUnder } from "#lib/approvals/standing.ts";
  import type { ToolLine } from "#lib/threads/threads.remote.ts";
  import { conversation, followInstall } from "#lib/threads/threads.remote.ts";
  import InView from "#lib/threads/InView.svelte";
  import ReplyBox from "#lib/threads/ReplyBox.svelte";
  import ThreadHeader from "#lib/threads/ThreadHeader.svelte";
  import ThreadLine from "#lib/threads/ThreadLine.svelte";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";

  let { threadId }: { threadId: string } = $props();

  const thread = $derived(await conversation(threadId));

  // Live, over the tab's one connection: each thread's revision, and the reply its agent is writing.
  const followed = $derived(await followInstall());

  // The revision the page last asked to read, so each change reads the thread once, not once per draft tick.
  let asked: string | undefined;

  // A change from anywhere, this tab or another, moves the revision past what the page read: read it again. After a
  // restart the counts start over in a new run, so a different run counts as newer too.
  $effect(() => {
    const now = `${followed.run}/${followed.revisions[threadId] ?? 0}`;

    const newer =
      followed.run !== thread.revision.run ||
      (followed.revisions[threadId] ?? 0) > thread.revision.count;

    if (newer && now !== asked) {
      asked = now;
      void conversation(threadId).refresh();
    }
  });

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

  const reply = untrack(() => unsentReply(threadId).form);

  const isWriting = $derived((reply.fields.text.value() ?? "").trim() !== "");
</script>

<PageTitle title={thread.title} />

<!-- Its messages scroll between its header and its box. -->
<div class="flex h-dvh flex-col">
  <ThreadHeader {threadId} />

  <!-- Following the end would push the first card out of sight. -->
  <MessageScrollerProvider autoScroll={open.length === 0}>
    <MessageScroller class="flex-1">
      <MessageScrollerViewport aria-label="Messages">
        <!-- 640px of text, with the space beside it. -->
        <MessageScrollerContent
          class="mx-auto w-full max-w-176 gap-6.5 px-8 py-7 max-md:gap-5 max-md:px-5 max-md:py-3"
        >
          {#each thread.lines as line (line.id)}
            <!-- Your message anchors its turn at the reading line; the reply grows below it.
              An item cuts what reaches past it, so it leaves room for a focus ring. -->
            <MessageScrollerItem
              messageId={line.id}
              scrollAnchor={line.kind === "yours"}
              class="-m-1 p-1"
            >
              <ThreadLine
                {line}
                agent={thread.agent}
                draft={shown?.turnId === line.id ? shown : undefined}
                {asking}
              />
            </MessageScrollerItem>
          {:else}
            <p class="text-sm text-muted-foreground">
              Say what you need. {thread.agent} answers here.
            </p>
          {/each}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton />
    </MessageScroller>
  </MessageScrollerProvider>

  <ReplyBox {threadId} isWaiting={open.length > 0} />
</div>

{#snippet asking({ call, callId }: ToolLine)}
  <!-- The newest, as some providers reuse call ids across steps. -->
  {@const found = approvals.findLast(({ approval }) => approval.callId === callId)}
  {@const above = open.filter(({ id }) => found !== undefined && id < found.id)}
  <!-- None waits yet for a moment, when the thread is read before what waits on you. -->
  {#if found || waiting.length > 0}
    <InView isWanted={found !== undefined && isUndecided(found.standing) && above.length === 0}>
      <ApprovalInThread
        {call}
        approval={found?.approval}
        standing={found?.standing}
        isFirst={!isWriting && above.length === 0}
        place={placeUnder(above)}
        isLast={open.length === 0}
        ondecide={(decision) => found && void decisions.decide(found.id, decision)}
      />
    </InView>
  {/if}
{/snippet}
