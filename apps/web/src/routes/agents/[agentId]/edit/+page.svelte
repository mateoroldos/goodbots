<script lang="ts">
  import { page } from "$app/state";
  import EditAgent from "#lib/agents/EditAgent.svelte";

  const agentId = $derived(page.params.agentId ?? "");
</script>

{#key agentId}
  <EditAgent {agentId} />
{/key}
