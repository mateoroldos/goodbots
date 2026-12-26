<script lang="ts">
  import type { Snippet } from "svelte";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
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

  let isRead = $state(false);
  let isReading = $state(false);
  let hasFailed = $state(false);

  /** Reads the call once you open it, as its answer can be long, and before it shows. */
  async function read() {
    if (isRead || isReading) {
      return;
    }

    isReading = true;
    hasFailed = false;

    try {
      // Kit keeps a read that failed: each time you open it reads again.
      const detail = callDetail({ threadId, callId: tool.id });
      await detail.refresh();
      await detail;

      isRead = true;
    } catch {
      hasFailed = true;
    } finally {
      isReading = false;
    }
  }
</script>

<details class="group/call" ontoggle={(event) => event.currentTarget.open && void read()}>
  <summary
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
  {#if isReading}
    <div class="mt-1"><Waiting>Reading this call</Waiting></div>
  {/if}
  {#if hasFailed}
    <p role="alert" class="mt-1 text-destructive">
      Couldn't read this call. Close it, then open it again.
    </p>
  {/if}
  {#if isRead}
    <CallPanel {threadId} {tool} />
  {/if}
</details>
