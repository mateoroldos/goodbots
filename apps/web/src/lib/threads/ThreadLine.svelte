<script lang="ts">
  import { Bubble, BubbleContent } from "@goodbots/ui/ui/bubble";
  import ReplyLine from "#lib/threads/ReplyLine.svelte";
  import type { Draft, Line } from "#lib/threads/threads.remote.ts";

  interface Props {
    line: Line;
    /** The name of the thread's agent. */
    agent: string;
    /** What the agent is writing in this line. */
    draft: Draft | undefined;
  }

  let { line, agent, draft }: Props = $props();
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
  <ReplyLine reply={line} {agent} {draft} />
{:else if line.kind === "yours"}
  <Bubble variant="muted" align="end" class="ml-auto max-w-[78%] max-md:max-w-[86%]">
    <BubbleContent class="px-3.5 py-2.5 leading-normal whitespace-pre-wrap max-md:text-base"
      >{line.text}</BubbleContent
    >
  </Bubble>
{:else if line.kind === "sees"}
  {@render aside(`What ${agent} was told with this message`, line.text)}
{:else}
  {@render aside(
    `Earlier messages summarised. ${agent} reads this summary instead of them.`,
    line.text,
  )}
{/if}
