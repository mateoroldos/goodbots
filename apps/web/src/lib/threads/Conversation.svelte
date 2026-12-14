<script lang="ts">
  import { invalidate } from "$app/navigation";
  import { act, explain } from "#lib/api/client.ts";
  import { Author, textOf } from "@goodbots/domain/message";
  import type { Message } from "@goodbots/domain/message";
  import type { ThreadId } from "@goodbots/domain/thread";
  import { Exit } from "effect";

  let {
    threadId,
    messages,
    agent,
  }: { threadId: ThreadId; messages: ReadonlyArray<Message>; agent: string } = $props();

  let draft = $state("");
  let pending = $state("");
  let failure = $state("");

  const send = async (event: SubmitEvent) => {
    event.preventDefault();

    const text = draft.trim();

    if (text === "" || pending !== "") {
      return;
    }

    pending = text;
    failure = "";
    draft = "";

    const exit = await act((api) =>
      api.threads.send({ params: { threadId }, payload: { text } }),
    );

    if (Exit.isFailure(exit)) {
      failure = explain(exit.cause, {
        ThreadNotFound: "This thread is gone.",
        AgentNotFound: `${agent}'s file is gone from the workspace.`,
        ServiceUnavailable: `${agent} couldn't answer. Check that the server has a model key.`,
      });
    }

    // The server keeps your message even when the turn fails, so reload what it stored.
    await invalidate(`api:thread:${threadId}`);
    pending = "";
  };
</script>

<section aria-label="Messages">
  {#each messages as message (message.id)}
    {@const yours = Author.guards.You(message.author)}
    <article class={yours ? "you" : "agent"}>
      <p class="who">{yours ? "You" : agent}</p>
      <p class="text">{textOf(message)}</p>
    </article>
  {:else}
    {#if pending === ""}
      <p class="quiet">Say what you need. {agent} answers here.</p>
    {/if}
  {/each}

  {#if pending !== ""}
    <article class="you" aria-busy="true">
      <p class="who">You</p>
      <p class="text">{pending}</p>
    </article>
  {/if}

  <p class="quiet" role="status">{pending === "" ? "" : `${agent} is thinking…`}</p>
  <p class="error" role="alert">{failure}</p>
</section>

<form onsubmit={send}>
  <label for="draft" class="hidden">Message to {agent}</label>
  <input id="draft" bind:value={draft} placeholder="Write to {agent}" disabled={pending !== ""} />
  <button type="submit" disabled={pending !== "" || draft.trim() === ""}>Send</button>
</form>

<style>
  section {
    display: grid;
    gap: 18px;
    max-width: 680px;
    padding: var(--space-4);
  }

  article {
    display: grid;
    gap: var(--space-1);
  }

  p {
    margin: 0;
  }

  .who {
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
  }

  .text {
    line-height: 1.55;
    white-space: pre-wrap;
  }

  .agent .text {
    font-family: var(--serif);
    font-size: 17px;
  }

  .quiet {
    color: var(--muted);
  }

  .quiet:empty,
  .error:empty {
    display: none;
  }

  form {
    display: flex;
    gap: var(--space-2);
    max-width: 680px;
    padding: 0 var(--space-4) var(--space-4);
  }

  input {
    flex: 1;
    padding: 10px 12px;
  }

  .hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
