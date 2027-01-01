<script lang="ts">
  import { SheetTitle } from "@goodbots/ui/ui/sheet";
  import AgentCard from "#lib/agents/AgentCard.svelte";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import AgentName from "#lib/agents/AgentName.svelte";
  import type { ComponentProps } from "svelte";
  import SideSheet from "#lib/page/SideSheet.svelte";
  import { agentPanel, hasRoomBeside, setAgentPanel } from "#lib/threads/agent-panel.ts";

  let { agent, projectId }: ComponentProps<typeof AgentCard> = $props();

  let isSheetOpen = $state(false);

  // Once it has room beside the thread, the sheet stays closed when that goes.
  $effect(() => {
    if (hasRoomBeside.current) {
      isSheetOpen = false;
    }
  });

  let button = $state<HTMLElement>();
  let title = $state<HTMLElement | null>(null);
</script>

<!-- Who answers here. It opens what that agent does next, can use and remembers. -->
<button
  bind:this={button}
  type="button"
  title="About {agent.name}"
  aria-expanded={hasRoomBeside.current ? agentPanel.isOpen : isSheetOpen}
  aria-haspopup={hasRoomBeside.current ? undefined : "dialog"}
  class="-mr-2 ml-auto max-w-2/5 shrink-0 cursor-pointer truncate rounded-md px-2 py-1 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11 xl:aria-expanded:bg-muted xl:aria-expanded:text-foreground"
  onclick={() => {
    if (hasRoomBeside.current) {
      setAgentPanel(!agentPanel.isOpen);
    } else {
      isSheetOpen = true;
    }
  }}
>
  <!-- A phone keeps the room for the title: the box below says the name. -->
  <span class="md:hidden"><AgentFace {agent} class="size-7 rounded-md" /></span>
  <span class="max-md:hidden"><AgentName {agent} /></span>
</button>

<SideSheet
  open={isSheetOpen && !hasRoomBeside.current}
  {title}
  onclose={() => (isSheetOpen = false)}
  onrefocus={() => button?.focus()}
>
  <SheetTitle bind:ref={title} tabindex={-1} class="sr-only">About {agent.name}</SheetTitle>
  <div
    class="min-h-0 overflow-y-auto overscroll-contain pb-3 max-md:pb-foot-3 max-md:min-h-[50dvh]"
  >
    <AgentCard {agent} {projectId} />
  </div>
</SideSheet>
