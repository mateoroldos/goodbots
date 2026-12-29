<script lang="ts">
  import type { Snippet } from "svelte";
  import { Bubble, BubbleContent } from "@goodbots/ui/ui/bubble";
  import ReplyLine from "#lib/threads/ReplyLine.svelte";
  import SentPictures from "#lib/threads/SentPictures.svelte";
  import type { Line, ToolLine } from "#lib/threads/lines.ts";
  import type { Draft } from "#lib/threads/threads.remote.ts";

  interface Props {
    threadId: string;
    line: Line;
    /** The name of the thread's agent. */
    agent: string;
    /** What the agent is writing in this line. */
    draft: Draft | undefined;
    /** A call that waits on you. */
    asking: Snippet<[ToolLine]>;
  }

  let { threadId, line, agent, draft, asking }: Props = $props();
</script>

{#snippet aside(summary: string, text: string)}
  <details class="text-sm text-muted-foreground">
    <summary class="w-fit cursor-pointer wrap-anywhere hover:text-foreground max-md:py-3"
      >{summary}</summary
    >
    <p class="mt-1 wrap-anywhere whitespace-pre-wrap">{text}</p>
  </details>
{/snippet}

{#if "tools" in line}
  <ReplyLine {threadId} reply={line} {agent} {draft} {asking} />
{:else if line.kind === "yours"}
  <div class="ml-auto grid w-fit max-w-[78%] grid-cols-1 gap-2 max-md:max-w-[86%]">
    {#if line.pictures.length > 0}
      <SentPictures pictures={line.pictures} />
    {/if}
    {#if line.text !== ""}
      <Bubble variant="muted" align="end" class="max-w-full justify-self-end">
        <BubbleContent class="px-3.5 py-2.5 leading-normal whitespace-pre-wrap max-md:text-base"
          >{line.text}</BubbleContent
        >
      </Bubble>
    {/if}
  </div>
{:else if line.kind === "sees"}
  {@render aside(`What ${agent} was told with this message`, line.text)}
{:else}
  {@render aside(
    `Earlier messages summarised. ${agent} reads this summary instead of them.`,
    line.text,
  )}
{/if}
