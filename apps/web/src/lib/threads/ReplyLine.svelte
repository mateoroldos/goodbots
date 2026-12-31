<script lang="ts">
  import type { Snippet } from "svelte";
  import { resolve } from "$app/paths";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import { decisionWords } from "#lib/approvals/decision-words.ts";
  import InstructedHere from "#lib/agents/InstructedHere.svelte";
  import RememberedHere from "#lib/memory/RememberedHere.svelte";
  import BoardChangedHere from "#lib/projects/BoardChangedHere.svelte";
  import ScheduledHere from "#lib/schedules/ScheduledHere.svelte";
  import { offline } from "#lib/page/offline.svelte.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import AgentMarkdown from "#lib/text/AgentMarkdown.svelte";
  import CallDetails from "#lib/threads/CallDetails.svelte";
  import type { Reply, ToolLine } from "#lib/threads/lines.ts";
  import type { Draft } from "#lib/threads/threads.remote.ts";
  import Elapsed from "#lib/time/Elapsed.svelte";
  import CallLine from "#lib/tools/CallLine.svelte";

  interface Props {
    threadId: string;
    reply: Reply;
    agent: string;
    draft: Draft | undefined;
    /** A call that waits on you. */
    asking: Snippet<[ToolLine]>;
  }

  let { threadId, reply, agent, draft, asking }: Props = $props();

  // A reply that works holds only its stored steps' text: the draft goes on from it.
  const text = $derived(
    reply.kind === "working" ? (draft?.text.slice(reply.from) ?? reply.text).trimEnd() : reply.text,
  );

  const done = $derived(reply.tools.filter(({ state }) => state === "done"));

  /**
   * The one finished call, when goodbots didn't write its tool: the line that names it opens on it. Not before the
   * reply ends: a second call would close what you read.
   */
  const only = $derived(
    reply.kind !== "working" &&
      reply.kind !== "waiting" &&
      done.length === 1 &&
      done[0]?.call.others
      ? done[0]
      : undefined,
  );

  /** What a call that didn't work out says first. */
  const says: Partial<Record<ToolLine["state"], string>> = {
    failed: "Couldn't:",
    denied: `${decisionWords.denied}:`,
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
  {#if only}
    <div class="text-muted-foreground">
      <CallDetails {threadId} tool={only}
        >{reply.done}{#if only.call.detail !== undefined}: <AgentText
            text={only.call.detail}
          />{/if}</CallDetails
      >
    </div>
  {:else if done.length > 0}
    <details class="group text-muted-foreground">
      <summary
        class="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11 [&::-webkit-details-marker]:hidden"
        >{reply.done}<CaretDownIcon
          aria-hidden="true"
          class="size-3 shrink-0 group-open:rotate-180"
        /></summary
      >
      <ul class="mt-1 grid gap-1">
        {#each done as tool (tool.id)}
          <li class="wrap-anywhere">
            {#if tool.call.others}
              <CallDetails {threadId} {tool}><CallLine call={tool.call} /></CallDetails>
            {:else}
              <CallLine call={tool.call} />
            {/if}
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  {#each reply.tools as tool (tool.id)}
    {#if says[tool.state] !== undefined}
      <div
        class={[
          "wrap-anywhere",
          tool.state === "failed" ? "text-destructive" : "text-muted-foreground",
        ]}
      >
        {#if tool.call.others}
          <CallDetails {threadId} {tool}
            >{says[tool.state]} <CallLine call={tool.call} /></CallDetails
          >
        {:else}
          <p>{says[tool.state]} <CallLine call={tool.call} /></p>
        {/if}
      </div>
    {/if}
  {/each}

  {#if text !== ""}
    <div class="font-serif text-[1.0625rem] leading-normal text-pretty max-md:text-lg">
      <AgentMarkdown {text} />
    </div>
  {/if}

  {#if reply.unseenBy !== undefined}
    <p class="wrap-anywhere text-muted-foreground">
      {reply.unseenBy} didn’t take the pictures, so {agent} didn’t get them. Choose
      <a href={resolve("/model")} class="underline underline-offset-4 hover:text-foreground"
        >another model</a
      >, then ask again.
    </p>
  {/if}

  {#each reply.instructed as versionId (versionId)}
    <InstructedHere {threadId} {versionId} />
  {/each}

  {#if reply.isLastOfTurn}
    <ScheduledHere turnId={reply.turnId} />
    <RememberedHere turnId={reply.turnId} />
    <BoardChangedHere {threadId} turnId={reply.turnId} />
  {/if}

  <!-- After what the agent said, which says what it asks for. -->
  {#each reply.tools as tool (tool.id)}
    {#if tool.state === "waiting"}
      {@render asking(tool)}
    {/if}
  {/each}

  {#if reply.kind === "working"}
    <p class="flex items-baseline gap-2">
      <span
        aria-hidden="true"
        class={[
          "size-1.5 shrink-0 -translate-y-0.5 rounded-full",
          offline.current ? "bg-foreground" : "bg-success",
        ]}
      ></span>
      <span role="status" class="wrap-anywhere"
        >{#if offline.current}Can’t reach goodbots. What {agent} does shows again once it’s back.{:else}{draft?.doing ??
            (text === "" ? `${agent} is working` : `${agent} is writing`)}{/if}</span
      >
      {#if !offline.current}<Elapsed since={reply.since} />{/if}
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
