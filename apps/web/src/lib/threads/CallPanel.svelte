<script lang="ts">
  import AgentText from "#lib/text/AgentText.svelte";
  import Folded from "#lib/text/Folded.svelte";
  import { oneLine } from "#lib/text/agent-text.ts";
  import type { ToolLine } from "#lib/threads/lines.ts";
  import { callDetail } from "#lib/threads/threads.remote.ts";
  import ParamValue from "#lib/tools/ParamValue.svelte";

  let { threadId, tool }: { threadId: string; tool: ToolLine } = $props();

  const { name, input, said } = $derived(await callDetail({ threadId, callId: tool.id }));

  /** Whether the line says why it failed whole already, or that the tool didn't say. */
  const isInLine = $derived(
    tool.state === "failed" && said !== undefined && tool.why?.endsWith(oneLine(said.text)),
  );
</script>

<div class="mt-1.5 mb-2 grid gap-3 rounded-lg bg-muted px-3.5 py-3 text-foreground">
  <p class="font-mono text-xs wrap-anywhere text-muted-foreground"><bdo dir="ltr">{name}</bdo></p>
  {#if input.length > 0}
    <Folded><ParamValue value={{ kind: "fields", fields: input }} /></Folded>
  {:else}
    <p class="text-muted-foreground">No params</p>
  {/if}
  {#if said && !isInLine}
    <div>
      <p class="mb-0.5 text-xs text-muted-foreground">
        {tool.state === "unanswered" ? "Why there's no result" : "What came back"}
      </p>
      {#if oneLine(said.text) === ""}
        <p class="text-muted-foreground">Nothing</p>
      {:else}
        <Folded>
          <p class="wrap-anywhere whitespace-pre-wrap"><AgentText text={said.text} /></p>
        </Folded>
        {#if said.isCut}
          <p class="mt-1 text-muted-foreground">
            This is only its start: the rest is too long to show.
          </p>
        {/if}
      {/if}
    </div>
  {/if}
</div>
