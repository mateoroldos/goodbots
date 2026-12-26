<script lang="ts">
  import type { Snippet } from "svelte";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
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

<details class="group/call" ontoggle={(event) => event.currentTarget.open && (isOpened = true)}>
  <summary
    bind:this={summary}
    class="w-fit cursor-pointer list-none rounded-sm wrap-anywhere outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:py-3 [&::-webkit-details-marker]:hidden"
  >
    {@render children()}&nbsp;<CaretDownIcon
      aria-hidden="true"
      class="inline size-3 group-open/call:rotate-180"
    />
    {#if tool.why !== undefined}
      <span class="block text-muted-foreground"><AgentText text={tool.why} /></span>
    {/if}
  </summary>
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
</details>
