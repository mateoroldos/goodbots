<script lang="ts">
  import { page } from "$app/state";
  import AgentVersions from "#lib/agents/AgentVersions.svelte";
  import { agentTools, listAgents } from "#lib/agents/agents.remote.ts";

  const agentId = $derived(page.params.agentId ?? "");
  const agent = $derived((await listAgents()).find(({ id }) => id === agentId));
  const tools = $derived(await agentTools(agentId));
</script>

<div class="grid max-w-2xl gap-10 p-8">
  <hgroup class="grid gap-2 wrap-anywhere">
    <h1 class="text-2xl font-semibold tracking-tight">{agent?.name ?? agentId}</h1>
    {#if !agent}
      <p class="text-muted-foreground">
        No file in the workspace has this name: renamed or removed.
      </p>
    {:else if tools}
      <p class="text-muted-foreground">
        {#if tools.length === 0}
          {agent.name} has no tools to use.
        {:else}
          {agent.name} can use:
          {tools
            .map(
              ({ name, service, inProjectsOnly }) =>
                `${name}${service ? ` with ${service}` : ""}${inProjectsOnly ? " in projects" : ""}`,
            )
            .join(", ")}.
        {/if}
      </p>
    {/if}
  </hgroup>

  {#key agentId}
    <div><AgentVersions {agentId} name={agent?.name ?? agentId} /></div>
  {/key}
</div>
