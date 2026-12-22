<script lang="ts">
  import { resolve } from "$app/paths";
  import { Bubble, BubbleContent } from "@goodbots/ui/ui/bubble";
  import CallLine from "#lib/tools/CallLine.svelte";
  import type { Line } from "#lib/threads/threads.remote.ts";

  interface Props {
    line: Line;
    /** The name of the thread's agent. */
    agent: string;
    /** What the agent is writing in this line. */
    draft: string | undefined;
  }

  let { line, agent, draft }: Props = $props();

  // A line that works holds no text of its own yet.
  const said = $derived(line.kind === "working" ? (draft ?? "") : line.text);
</script>

{#snippet aside(summary: string, text: string)}
  <details class="text-sm text-muted-foreground">
    <summary class="w-fit cursor-pointer wrap-anywhere hover:text-foreground max-md:py-3"
      >{summary}</summary
    >
    <p class="mt-1 wrap-anywhere whitespace-pre-wrap">{text}</p>
  </details>
{/snippet}

{#if line.kind === "yours"}
  <Bubble variant="muted" align="end" class="ml-auto max-w-[78%] max-md:max-w-[86%]">
    <BubbleContent class="px-3.5 py-2.5 leading-normal whitespace-pre-wrap max-md:text-base"
      >{line.text}</BubbleContent
    >
  </Bubble>
{:else if line.kind === "sees"}
  {@render aside(`What ${agent} was told with this message`, line.text)}
{:else if line.kind === "summary"}
  {@render aside(
    `Earlier messages summarised. ${agent} reads this summary instead of them.`,
    line.text,
  )}
{:else}
  <div class="grid grid-cols-1 gap-2.5 text-sm">
    {#if line.tools.length > 0}
      <!-- What the agent did on its way to the reply; a failed call reads as one. -->
      <ul class="grid gap-1 text-muted-foreground">
        {#each line.tools as tool (tool.id)}
          <li class={["wrap-anywhere", tool.failed && "text-destructive"]}>
            {#if tool.failed}Couldn't:{:else if tool.waiting}Needs you:{/if}
            <CallLine call={tool.call} />
          </li>
        {/each}
      </ul>
    {/if}

    {#if line.kind === "problem"}
      <p class="wrap-anywhere text-destructive">{line.text}</p>
    {:else if line.kind === "stopped"}
      <p class="text-muted-foreground">{line.text}</p>
    {:else if said !== ""}
      <p
        class="font-serif text-[1.0625rem] leading-normal text-pretty wrap-anywhere whitespace-pre-wrap max-md:text-lg"
      >
        {said}
      </p>
    {/if}

    {#if line.kind === "working"}
      <p role="status" class="flex items-center gap-2">
        <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-success"></span>
        {agent} is {draft === undefined ? "working" : "writing"}
      </p>
    {:else if line.kind === "waiting"}
      <p role="status" class="wrap-anywhere text-muted-foreground">
        {agent} is waiting on you.
        <a href={resolve("/")} class="underline underline-offset-4">Approve or deny</a>; what you
        send meanwhile goes with it.
      </p>
    {/if}
  </div>
{/if}
