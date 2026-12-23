<script lang="ts">
  import { page } from "$app/state";
  import EditAgent from "#lib/agents/EditAgent.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";

  const agentId = $derived(page.params.agentId ?? "");
</script>

<PageColumn>
  {#key agentId}
    <EditAgent {agentId} />
  {/key}
</PageColumn>
