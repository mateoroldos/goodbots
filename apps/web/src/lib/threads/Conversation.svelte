<script lang="ts">
  import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
  } from "@goodbots/ui/ui/message-scroller";
  import { conversation, followInstall } from "#lib/threads/threads.remote.ts";
  import ReplyBox from "#lib/threads/ReplyBox.svelte";
  import ThreadHeader from "#lib/threads/ThreadHeader.svelte";
  import ThreadLine from "#lib/threads/ThreadLine.svelte";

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
</script>

<div class="flex h-full flex-col">
  <ThreadHeader {threadId} />

  <MessageScrollerProvider autoScroll>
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

  <ReplyBox {threadId} />
</div>
