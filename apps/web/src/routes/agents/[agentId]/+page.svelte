<script lang="ts">
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import AgentInitial from "#lib/agents/AgentInitial.svelte";
  import AgentInstructions from "#lib/agents/AgentInstructions.svelte";
  import AgentThreads from "#lib/agents/AgentThreads.svelte";
  import AgentTools from "#lib/agents/AgentTools.svelte";
  import AgentVersions from "#lib/agents/AgentVersions.svelte";
  import { agentInstructions, agentTools, listAgents } from "#lib/agents/agents.remote.ts";
  import Dock from "#lib/page/Dock.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";
  import { followInstall } from "#lib/threads/threads.remote.ts";

  const agentId = $derived(page.params.agentId ?? "");

  // The layout refreshes the agents; a version restored in another tab changes these too. Before the reads below, so a
  // change while they load counts.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => [agentInstructions(agentId), agentTools(agentId)],
  );

  const agent = $derived((await listAgents()).find(({ id }) => id === agentId));
</script>

<PageTitle title={agent?.name ?? agentId} />

<!-- Another agent starts afresh: its box, and how much of its instructions you read. -->
{#key agentId}
  <PageColumn>
    <header class="flex items-center gap-4 max-sm:gap-3.5">
      <AgentInitial
        name={agent?.name ?? agentId}
        class="size-14 rounded-lg font-serif text-3xl font-normal"
      />
      <hgroup class="grid min-w-0 flex-1 gap-1">
        <Headline>{agent?.name ?? agentId}</Headline>
        {#if !agent}
          <p class="text-sm text-muted-foreground">
            No file in the workspace has this name: renamed or removed.
          </p>
        {/if}
      </hgroup>
      <AgentVersions {agentId} name={agent?.name ?? agentId} />
    </header>

    {#if agent}
      <Dock><NewThreadBox {agentId} /></Dock>
      <AgentInstructions {agentId} />
      <AgentTools {agent} />
    {/if}

    <AgentThreads {agentId} />
  </PageColumn>
{/key}
