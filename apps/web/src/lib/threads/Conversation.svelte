<script lang="ts">
  import { resolve } from "$app/paths";
  import { isHttpError } from "@sveltejs/kit";
  import { Badge } from "@goodbots/ui/ui/badge";
  import { Bubble, BubbleContent } from "@goodbots/ui/ui/bubble";
  import { Button } from "@goodbots/ui/ui/button";
  import { Input } from "@goodbots/ui/ui/input";
  import { Marker, MarkerContent } from "@goodbots/ui/ui/marker";
  import { Message, MessageContent } from "@goodbots/ui/ui/message";
  import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
  } from "@goodbots/ui/ui/message-scroller";
  import { Textarea } from "@goodbots/ui/ui/textarea";
  import { untrack } from "svelte";
  import CallLine from "#lib/tools/CallLine.svelte";
  import { sendOnEnter } from "#lib/threads/send-on-enter.ts";
  import {
    conversation,
    followInstall,
    renameThread,
    stopThread,
  } from "#lib/threads/threads.remote.ts";
  import { unsentReply } from "#lib/threads/drafts.svelte.ts";

  let { threadId }: { threadId: string } = $props();

  // Each thread keeps its own, so what you wrote here waits here. The page makes a new conversation for each thread.
  const { form: reply, unsent: draft } = untrack(() => unsentReply(threadId));

  let failure = $state<string>();

  const isEmpty = $derived((reply.fields.text.value() ?? "").trim() === "");

  let renaming = $state(false);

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
  <header class="flex flex-wrap items-baseline gap-2 border-b px-8 py-4">
    {#if renaming}
      <form
        {...renameThread.enhance(async (form) => {
          if (await form.submit()) {
            renaming = false;
          }
        })}
        class="flex items-center gap-2"
      >
        <input {...renameThread.fields.threadId.as("hidden", threadId)} />
        <!-- svelte-ignore a11y_autofocus -->
        <Input
          {...renameThread.fields.title.as("text")}
          aria-label="Title"
          required
          autofocus
          onkeydown={(event) => {
            if (event.key === "Escape" && !event.isComposing) {
              renaming = false;
            }
          }}
        />
        <Button type="submit" size="sm" disabled={renameThread.pending > 0}>Save</Button>
        <Button type="button" size="sm" variant="ghost" onclick={() => (renaming = false)}
          >Cancel</Button
        >
        {#each renameThread.fields.title.issues() ?? [] as issue (issue.message)}
          <p class="text-sm text-destructive">{issue.message}</p>
        {/each}
      </form>
    {:else}
      <h1 class="min-w-0 text-lg font-semibold tracking-tight wrap-anywhere">
        <button
          type="button"
          title="Rename"
          class={[
            "rounded-sm text-left underline-offset-4 hover:underline",
            thread.isUnnamed && "text-muted-foreground",
          ]}
          onclick={() => {
            // The title as it is now: one that changes while you type leaves your words alone.
            renameThread.fields.title.set(thread.title);
            renaming = true;
          }}>{thread.title}</button
        >
      </h1>
    {/if}
    <span class="min-w-0 text-sm text-muted-foreground wrap-anywhere"
      >with <a
        href={resolve("/agents/[agentId]", { agentId: thread.agentId })}
        class="underline underline-offset-4">{thread.agent}</a
      ></span
    >
    {#if thread.agentIsGone}
      <span class="text-sm text-muted-foreground">(renamed or removed)</span>
    {/if}
    {#if thread.readOutside}
      <Badge variant="outline" class="ml-auto">Read the web · asks before sending</Badge>
    {/if}
  </header>

  <MessageScrollerProvider autoScroll>
    <MessageScroller class="flex-1">
      <MessageScrollerViewport aria-label="Messages">
        <MessageScrollerContent class="mx-auto w-full max-w-2xl gap-5 px-8 py-6">
          {#each thread.lines as line (line.id)}
            <!-- Your message anchors its turn at the reading line; the reply grows below it. -->
            <MessageScrollerItem messageId={line.id} scrollAnchor={line.kind === "yours"}>
              {#if line.tools.length > 0}
                <!-- What the agent did on its way to the reply; a failed call reads as one. -->
                <ul class="mb-2 grid gap-1 text-sm text-muted-foreground">
                  {#each line.tools as tool (tool.id)}
                    <li class={["wrap-anywhere", tool.failed && "text-destructive"]}>
                      {#if tool.failed}Couldn't:{:else if tool.waiting}Needs you:{/if}
                      <CallLine call={tool.call} />
                    </li>
                  {/each}
                </ul>
              {/if}
              {#if line.kind === "yours" || line.kind === "agent"}
                <Message align={line.kind === "yours" ? "end" : "start"}>
                  <MessageContent>
                    <Bubble variant={line.kind === "yours" ? "muted" : "ghost"}>
                      <BubbleContent class="whitespace-pre-wrap">{line.text}</BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              {:else if line.kind === "working" && shown?.turnId === line.id}
                <Message align="start">
                  <MessageContent>
                    <Bubble variant="ghost">
                      <BubbleContent class="whitespace-pre-wrap">{shown.text}</BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              {:else if line.kind === "working"}
                <Marker role="status">
                  <MarkerContent class="shimmer">{thread.agent} is thinking…</MarkerContent>
                </Marker>
              {:else if line.kind === "waiting"}
                {#if line.text !== ""}
                  <Message align="start">
                    <MessageContent>
                      <Bubble variant="ghost">
                        <BubbleContent class="whitespace-pre-wrap">{line.text}</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                {/if}
                <Marker role="status">
                  <MarkerContent>
                    {thread.agent} is waiting on you.
                    <a href={resolve("/")} class="underline underline-offset-4">Approve or deny</a>;
                    what you send meanwhile goes with it.
                  </MarkerContent>
                </Marker>
              {:else if line.kind === "sees"}
                <Marker>
                  <MarkerContent class="whitespace-pre-line">
                    {thread.agent} sees: {line.text}
                  </MarkerContent>
                </Marker>
              {:else if line.kind === "summary"}
                <Marker>
                  <details class="min-w-0">
                    <summary class="cursor-pointer">
                      Earlier messages summarised. {thread.agent} reads this summary instead of them.
                    </summary>
                    <p class="mt-2 whitespace-pre-wrap text-foreground">{line.text}</p>
                  </details>
                </Marker>
              {:else}
                <Marker class={line.kind === "problem" ? "text-destructive" : ""}>
                  <MarkerContent>{line.text}</MarkerContent>
                </Marker>
              {/if}
            </MessageScrollerItem>
          {:else}
            <p class="text-muted-foreground">Say what you need. {thread.agent} answers here.</p>
          {/each}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton />
    </MessageScroller>
  </MessageScrollerProvider>

  <form
    {...reply.enhance(async (form) => {
      if (isEmpty) {
        return;
      }

      failure = undefined;

      // The live conversation shows your message once it is stored. A send that fails stays here to send again,
      // where Kit would otherwise replace the page with its error page.
      try {
        await draft.send(() => form.submit());
      } catch (error) {
        failure = isHttpError(error)
          ? error.body.message
          : "Couldn't reach goodbots. Send again once you're back online.";
      }
    })}
    class="mx-auto grid w-full max-w-2xl grid-cols-1 gap-1 px-8 pb-8"
  >
    <div class="flex items-end gap-2">
      <input {...reply.fields.threadId.as("hidden", threadId)} />
      <input {...reply.fields.messageId.as("hidden", draft.messageId)} />
      <Textarea
        {...reply.fields.text.as("text")}
        aria-label="Message to {thread.agent}"
        placeholder="Write to {thread.agent}"
        rows={2}
        class="min-w-0"
        required
        onkeydown={(event) =>
          sendOnEnter(event, {
            form: event.currentTarget.form,
            canSend: !isEmpty && reply.pending === 0,
          })}
      />
      {#if thread.working}
        <Button type="button" variant="outline" onclick={() => stopThread(threadId)}>Stop</Button>
      {/if}
      <Button type="submit" disabled={reply.pending > 0}>Send</Button>
    </div>
    {#each reply.fields.text.issues() ?? [] as issue (issue.message)}
      <p class="text-sm text-destructive">{issue.message}</p>
    {/each}
    {#if failure !== undefined}
      <p role="alert" class="text-sm text-destructive">{failure}</p>
    {/if}
  </form>
</div>
