<script lang="ts">
  import { page } from "$app/state";
  import AgentHistory from "#lib/agents/AgentHistory.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";

  const agentId = $derived(page.params.agentId ?? "");
  const agent = $derived((await listAgents()).find(({ id }) => id === agentId));
</script>

<div class="grid max-w-2xl gap-10 p-8">
  <hgroup class="grid gap-2">
    <h1 class="text-2xl font-semibold tracking-tight">{agent?.name ?? agentId}</h1>
    {#if !agent}
      <p class="text-muted-foreground">
        No file in the workspace has this name: renamed or removed.
      </p>
    {/if}
  </hgroup>

  {#key agentId}
    <AgentHistory {agentId} />
  {/key}
</div>
