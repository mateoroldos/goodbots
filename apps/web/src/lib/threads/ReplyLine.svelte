<script lang="ts">
  import type { Snippet } from "svelte";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import AgentText from "#lib/text/AgentText.svelte";
  import AgentMarkdown from "#lib/text/AgentMarkdown.svelte";
  import type { Reply, ToolLine } from "#lib/threads/lines.ts";
  import type { Draft } from "#lib/threads/threads.remote.ts";
  import Elapsed from "#lib/time/Elapsed.svelte";
  import CallLine from "#lib/tools/CallLine.svelte";

  interface Props {
    reply: Reply;
    agent: string;
    draft: Draft | undefined;
    /** A call that waits on you. */
    asking: Snippet<[ToolLine]>;
  }

  let { reply, agent, draft, asking }: Props = $props();

  // A reply that works holds only its stored steps' text: the draft goes on from it.
  const text = $derived(
    reply.kind === "working" ? (draft?.text ?? reply.text).trimEnd() : reply.text,
  );

  const done = $derived(reply.tools.filter(({ state }) => state === "done"));

  /** What a call that didn't work out says first. */
  const says: Partial<Record<ToolLine["state"], string>> = {
    failed: "Couldn't:",
    denied: "Denied:",
    stopped: "Didn't run:",
    unanswered: "No result:",
  };
</script>

<!-- The keyboard stays here once you decided its last call. -->
<div
  data-reply
  tabindex="-1"
  class="grid grid-cols-1 gap-2.5 rounded-sm text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
  {#if done.length > 0}
    <details class="group text-muted-foreground">
      <summary
        class="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11 [&::-webkit-details-marker]:hidden"
        >{reply.done}<CaretDownIcon
          aria-hidden="true"
          class="size-3 shrink-0 group-open:rotate-180"
        /></summary
      >
      <ul class="mt-1 grid gap-1">
        {#each done as { id, call } (id)}
          <li class="wrap-anywhere"><CallLine {call} /></li>
        {/each}
      </ul>
    </details>
  {/if}

  {#each reply.tools as { id, call, state, why } (id)}
    {#if says[state] !== undefined}
      <div class="wrap-anywhere text-muted-foreground">
        <p class={[state === "failed" && "text-destructive"]}>
          {says[state]}
          <CallLine {call} />
        </p>
        {#if why !== undefined}
          <p><AgentText text={why} /></p>
        {/if}
      </div>
    {/if}
  {/each}

  {#if text !== ""}
    <div class="font-serif text-[1.0625rem] leading-normal text-pretty max-md:text-lg">
      <AgentMarkdown {text} />
    </div>
  {/if}

  <!-- After what the agent said, which says what it asks for. -->
  {#each reply.tools as tool (tool.id)}
    {#if tool.state === "waiting"}
      {@render asking(tool)}
    {/if}
  {/each}

  {#if reply.kind === "working"}
    <p class="flex items-baseline gap-2">
      <span aria-hidden="true" class="size-1.5 shrink-0 -translate-y-0.5 rounded-full bg-success"
      ></span>
      <span role="status" class="wrap-anywhere"
        >{draft?.doing ?? (text === "" ? `${agent} is working` : `${agent} is writing`)}</span
      >
      <Elapsed since={reply.since} />
    </p>
  {:else if reply.kind === "waiting"}
    <p role="status" class="wrap-anywhere text-muted-foreground">
      {agent} is waiting on you. What you send meanwhile goes with it.
    </p>
  {:else if reply.ending !== undefined}
    <p
      class={[
        "wrap-anywhere",
        reply.kind === "problem" ? "text-destructive" : "text-muted-foreground",
      ]}
    >
      {reply.ending}
    </p>
  {/if}
</div>
