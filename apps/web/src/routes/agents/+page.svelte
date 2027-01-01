<script lang="ts">
  import { resolve } from "$app/paths";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import AgentTile from "#lib/agents/AgentTile.svelte";
  import BrokenFiles from "#lib/agents/BrokenFiles.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  const { agents, broken } = $derived(await listAgents());
</script>

<PageTitle title="Agents" />
<PageBar title="Agents" />

<PageColumn>
  <header class="flex items-center justify-between gap-4">
    <Headline>
      {#if agents.length === 0}
        No agent works for you{broken.length === 0 ? " yet" : ""}
      {:else if agents.length === 1}
        One agent<span class="max-sm:hidden">&nbsp;works for you</span>
      {:else}
        {agents.length} agents<span class="max-sm:hidden">&nbsp;work for you</span>
      {/if}
    </Headline>
    {#if agents.length > 0 || broken.length > 0}
      <Button href={resolve("/new-agent")} variant="outline" class="max-sm:h-11">
        <PlusIcon aria-hidden="true" />New agent
      </Button>
    {/if}
  </header>

  <BrokenFiles />

  {#if agents.length === 0 && broken.length === 0}
    <EmptyScreen>
      Give one a name, a face and instructions, and start a thread with it.
      {#snippet action()}
        <Button href={resolve("/new-agent")} class="max-sm:h-11">Create your first agent</Button>
      {/snippet}
    </EmptyScreen>
  {:else if agents.length > 0}
    <ul class="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6">
      {#each agents as agent (agent.id)}
        <AgentTile {agent} />
      {/each}
    </ul>
  {/if}
</PageColumn>
