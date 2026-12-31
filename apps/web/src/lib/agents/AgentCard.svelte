<script lang="ts">
  import { resolve } from "$app/paths";
  import type { Face } from "@goodbots/domain/face";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import AgentAtAGlance from "#lib/agents/AgentAtAGlance.svelte";
  import AgentName from "#lib/agents/AgentName.svelte";
  import NotRead from "#lib/page/NotRead.svelte";
  import { listMemories } from "#lib/memory/memory.remote.ts";
  import { installModel } from "#lib/models/models.remote.ts";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";
  import Waiting from "#lib/page/Waiting.svelte";

  interface Props {
    agent: { readonly id: string; readonly name: string; readonly face?: Face | undefined };
    /** The project it works in here, which has memories of its own. */
    projectId: string | undefined;
  }

  let { agent, projectId }: Props = $props();

  let name = $state<HTMLElement>();
</script>

<!-- An agent beside its thread: only for looking, as each part opens the page where you change it. -->
<div class="divide-y text-sm">
  <!-- The sheet it is in where there is no room has a button to close it at the right. -->
  <p class="py-3 pr-14 pl-4 max-md:py-0.5 xl:pr-4">
    <a
      bind:this={name}
      href={resolve("/agents/[agentId]", { agentId: agent.id })}
      class="block w-fit max-w-full max-md:py-3 truncate rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      ><AgentName {agent} /></a
    >
  </p>
  <!-- What it reads doesn't hold up the thread. -->
  <svelte:boundary>
    <AgentAtAGlance agentId={agent.id} {projectId} />

    {#snippet pending()}<div class="px-4 py-3">
        <Waiting>Reading what it has</Waiting>
      </div>{/snippet}

    {#snippet failed(_, reset)}
      <div class="px-4 py-3">
        <NotRead
          queries={() => [listSchedules(), listMemories(), installModel(), listAgents()]}
          onread={() => {
            name?.focus();
            reset();
          }}>Couldn't read what it has.</NotRead
        >
      </div>
    {/snippet}
  </svelte:boundary>
</div>
