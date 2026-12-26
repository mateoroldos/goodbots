<script lang="ts">
  import GitBranchIcon from "phosphor-svelte/lib/GitBranchIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { SheetTitle } from "@goodbots/ui/ui/sheet";
  import { agentVersions, listAgents } from "#lib/agents/agents.remote.ts";
  import AgentHistory from "#lib/agents/AgentHistory.svelte";
  import NotRead from "#lib/page/NotRead.svelte";
  import Waiting from "#lib/page/Waiting.svelte";
  import SideSheet from "#lib/page/SideSheet.svelte";

  interface Props {
    agentId: string;
    /** Its name, or its id once no file has it. */
    name: string;
  }

  let { agentId, name }: Props = $props();

  let isOpen = $state(false);

  let button = $state<HTMLElement | null>(null);
  let title = $state<HTMLElement | null>(null);
</script>

<Button
  bind:ref={button}
  variant="outline"
  class="max-sm:size-11"
  aria-haspopup="dialog"
  onclick={() => (isOpen = true)}
>
  <GitBranchIcon aria-hidden="true" /><span class="max-sm:sr-only">Versions</span>
</Button>

<SideSheet open={isOpen} {title} onclose={() => (isOpen = false)} onrefocus={() => button?.focus()}>
  <SheetTitle
    bind:ref={title}
    tabindex={-1}
    class="flex gap-2.5 pt-4 pr-14 pb-4 pl-5 font-serif text-2xl font-normal tracking-tight wrap-anywhere outline-none md:pl-6"
  >
    <GitBranchIcon aria-hidden="true" class="mt-2 size-4 shrink-0" />
    <span class="min-w-0">Versions of {name}</span>
  </SheetTitle>
  <!-- On a phone the sheet is as tall as what it holds, so it would grow as the list comes. -->
  <div
    class="min-h-0 max-md:min-h-[50dvh] overflow-y-auto overscroll-contain px-5 pt-1 pb-6 md:px-6"
  >
    <svelte:boundary>
      <AgentHistory {agentId} />

      {#snippet pending()}<Waiting>Reading its versions</Waiting>{/snippet}

      {#snippet failed(_, reset)}
        <NotRead
          queries={() => [agentVersions({ agentId, after: undefined }), listAgents()]}
          onread={() => {
            title?.focus();
            reset();
          }}>Couldn't read its versions.</NotRead
        >
      {/snippet}
    </svelte:boundary>
  </div>
</SideSheet>
