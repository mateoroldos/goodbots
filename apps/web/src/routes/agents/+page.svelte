<script lang="ts">
  import AgentTile from "#lib/agents/AgentTile.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import FirstAgent from "#lib/agents/FirstAgent.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  const agents = $derived(await listAgents());
</script>

<PageTitle title="Agents" />

<PageColumn>
  <Headline>
    {#if agents.length === 0}
      No agent works for you yet
    {:else if agents.length === 1}
      One agent works for you
    {:else}
      {agents.length} agents work for you
    {/if}
  </Headline>

  {#if agents.length === 0}
    <FirstAgent />
  {:else}
    <ul class="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6">
      {#each agents as agent (agent.id)}
        <AgentTile {agent} />
      {/each}
    </ul>
  {/if}
</PageColumn>
