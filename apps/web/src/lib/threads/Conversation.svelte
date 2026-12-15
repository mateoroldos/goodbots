<script lang="ts">
  import { Bubble, BubbleContent } from "#lib/components/ui/bubble/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Marker, MarkerContent } from "#lib/components/ui/marker/index.ts";
  import { Message, MessageContent } from "#lib/components/ui/message/index.ts";
  import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
  } from "#lib/components/ui/message-scroller/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { Sent } from "#lib/threads/sent.ts";
  import { conversation, sendMessage, stopThread } from "#lib/threads/threads.remote.ts";

  let { threadId }: { threadId: string } = $props();

  const current = $derived(conversation(threadId));
  const thread = $derived(await current);

  // Shown once the send ends: why the agent didn't answer.
  const problem = $derived(
    sendMessage.pending === 0 && sendMessage.result !== undefined
      ? Sent.match(sendMessage.result, {
          Answered: () => "",
          Unanswered: ({ problem }) => problem,
          Stopped: () => "",
        })
      : "",
  );
</script>

<div class="flex h-full flex-col">
  <header class="flex items-baseline gap-2 border-b px-8 py-4">
    <h1 class="text-lg font-semibold tracking-tight">{thread.title}</h1>
    <span class="text-sm text-muted-foreground">with {thread.agent}</span>
  </header>

  <MessageScrollerProvider autoScroll>
    <MessageScroller class="flex-1">
      <MessageScrollerViewport aria-label="Messages">
        <MessageScrollerContent class="mx-auto w-full max-w-2xl gap-5 px-8 py-6">
          {#each thread.lines as line (line.id)}
            <!-- Your message anchors its turn at the reading line; the reply grows below it. -->
            <MessageScrollerItem messageId={line.id} scrollAnchor={line.yours}>
              <Message align={line.yours ? "end" : "start"}>
                <MessageContent>
                  <Bubble variant={line.yours ? "muted" : "ghost"}>
                    <BubbleContent class="whitespace-pre-wrap">{line.text}</BubbleContent>
                  </Bubble>
                </MessageContent>
              </Message>
            </MessageScrollerItem>
          {:else}
            <p class="text-muted-foreground">Say what you need. {thread.agent} answers here.</p>
          {/each}

          {#if sendMessage.pending > 0}
            <MessageScrollerItem messageId="thinking">
              <Marker role="status">
                <MarkerContent class="shimmer">{thread.agent} is thinking…</MarkerContent>
              </Marker>
            </MessageScrollerItem>
          {/if}
          {#if problem !== ""}
            <MessageScrollerItem messageId="problem">
              <Marker role="alert" class="text-destructive">
                <MarkerContent>{problem}</MarkerContent>
              </Marker>
            </MessageScrollerItem>
          {/if}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton />
    </MessageScroller>
  </MessageScrollerProvider>

  <form
    {...sendMessage.enhance(async (form) => {
      const text = form.fields.text.value() ?? "";

      form.element.reset();

      // Your message shows at once; the refreshed conversation replaces it when the turn ends.
      await form.submit().updates(
        current.withOverride((shown) => ({
          ...shown,
          lines: [...shown.lines, { id: "sending", yours: true, text }],
        })),
      );
    })}
    class="mx-auto flex w-full max-w-2xl items-end gap-2 px-8 pb-8"
  >
    <input {...sendMessage.fields.threadId.as("hidden", threadId)} />
    <Textarea
      {...sendMessage.fields.text.as("text")}
      aria-label="Message to {thread.agent}"
      placeholder="Write to {thread.agent}"
      rows={2}
      required
      disabled={sendMessage.pending > 0}
    />
    {#if sendMessage.pending > 0}
      <Button type="button" variant="outline" onclick={() => stopThread(threadId)}>Stop</Button>
    {:else}
      <Button type="submit">Send</Button>
    {/if}
  </form>
</div>
