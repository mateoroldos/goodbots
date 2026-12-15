<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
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

<header class="flex items-baseline gap-2 border-b px-8 py-4">
  <h1 class="text-lg font-semibold tracking-tight">{thread.title}</h1>
  <span class="text-sm text-muted-foreground">with {thread.agent}</span>
</header>

<section aria-label="Messages" class="grid max-w-2xl gap-5 px-8 py-6">
  {#each thread.lines as line (line.id)}
    <article class="grid gap-1">
      <p class="text-xs font-medium text-muted-foreground">{line.yours ? "You" : thread.agent}</p>
      <p class="whitespace-pre-wrap">{line.text}</p>
    </article>
  {:else}
    <p class="text-muted-foreground">Say what you need. {thread.agent} answers here.</p>
  {/each}

  <p role="status" class="text-sm text-muted-foreground empty:hidden">
    {sendMessage.pending > 0 ? `${thread.agent} is thinking…` : ""}
  </p>
  <p role="alert" class="text-sm text-destructive empty:hidden">
    {problem}
  </p>
</section>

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
  class="flex max-w-2xl items-end gap-2 px-8 pb-8"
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
