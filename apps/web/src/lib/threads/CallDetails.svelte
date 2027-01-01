<script lang="ts">
  import type { Snippet } from "svelte";
  import Fold from "#lib/page/Fold.svelte";
  import NotRead from "#lib/page/NotRead.svelte";
  import Waiting from "#lib/page/Waiting.svelte";
  import AgentText from "#lib/text/AgentText.svelte";
  import CallPanel from "#lib/threads/CallPanel.svelte";
  import type { ToolLine } from "#lib/threads/lines.ts";
  import { callDetail } from "#lib/threads/threads.remote.ts";

  interface Props {
    threadId: string;
    tool: ToolLine;
    /** The line that opens it. */
    children: Snippet;
  }

  let { threadId, tool, children }: Props = $props();

  /** Its answer can be long, so it is read once you open it. */
  let isOpened = $state(false);

  let summary = $state<HTMLElement>();
</script>

{#snippet under()}
  {#if tool.why !== undefined}
    <span class="block text-muted-foreground"><AgentText text={tool.why} /></span>
  {/if}
{/snippet}

<Fold
  bind:ref={summary}
  class="text-inherit"
  title={children}
  {under}
  onopen={() => (isOpened = true)}
>
  {#if isOpened}
    <svelte:boundary>
      <CallPanel {threadId} {tool} />

      {#snippet pending()}
        <div class="mt-1"><Waiting>Reading this call</Waiting></div>
      {/snippet}

      {#snippet failed(_, reset)}
        <div class="mt-1 mb-2">
          <NotRead
            queries={() => [callDetail({ threadId, callId: tool.id })]}
            onread={() => {
              summary?.focus();
              reset();
            }}>Couldn't read this call.</NotRead
          >
        </div>
      {/snippet}
    </svelte:boundary>
  {/if}
</Fold>
