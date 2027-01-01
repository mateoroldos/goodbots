<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { afterActivity, afterTries } from "#lib/activity/after-activity.svelte.ts";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import AgentInstructions from "#lib/agents/AgentInstructions.svelte";
  import AgentThreads from "#lib/agents/AgentThreads.svelte";
  import AgentTools from "#lib/agents/AgentTools.svelte";
  import AgentVersions from "#lib/agents/AgentVersions.svelte";
  import BrokenFiles from "#lib/agents/BrokenFiles.svelte";
  import {
    agentInstructions,
    agentTools,
    listAgents,
    toolProblems,
  } from "#lib/agents/agents.remote.ts";
  import Dock from "#lib/page/Dock.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  const agentId = $derived(page.params.agentId ?? "");

  // The layout refreshes the agents; a version restored in another tab changes these too. Before the reads below, so a
  // change while they load counts.
  afterActivity(() => [agentInstructions(agentId)]);

  // A connection that fails gives no tools, and one that is back gives them again.
  afterTries(() => [agentTools(agentId), toolProblems(agentId)]);

  const agent = $derived((await listAgents()).agents.find(({ id }) => id === agentId));
</script>

<PageTitle title={agent?.name ?? agentId} />
<PageBar title={agent?.name ?? agentId} parents={[{ title: "Agents", href: resolve("/agents") }]} />

<!-- Another agent starts afresh: its box, and how much of its instructions you read. -->
{#key agentId}
  <PageColumn>
    <header class="flex flex-wrap items-center gap-4 max-sm:gap-3.5">
      <AgentFace
        agent={agent ?? { name: agentId }}
        class="size-14 rounded-lg"
        letter="font-serif text-3xl font-normal"
      />
      <div class="grid min-w-0 flex-[1_1_4rem]"><Headline>{agent?.name ?? agentId}</Headline></div>
      <AgentVersions {agentId} name={agent?.name ?? agentId} />
    </header>

    <BrokenFiles {agentId}>
      <p class="text-sm text-muted-foreground">
        No file in the workspace has this name: renamed or removed.
      </p>
    </BrokenFiles>

    {#if agent}
      <Dock><NewThreadBox {agentId} /></Dock>
      <AgentInstructions {agentId} />
      <AgentTools {agent} />
    {/if}

    <AgentThreads {agentId} />
  </PageColumn>
{/key}
