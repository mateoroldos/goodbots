<script lang="ts">
  import { agentName } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import PageSection from "#lib/page/PageSection.svelte";
  import ThreadRow from "#lib/threads/ThreadRow.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  let { projectId }: { projectId: string } = $props();

  const threads = $derived(
    (await listThreads()).filter((thread) => thread.projectId === projectId),
  );

  const { agents } = $derived(await listAgents());
</script>

{#if threads.length > 0}
  <PageSection title="Threads">
    <ul class="divide-y text-sm">
      {#each threads as thread (thread.id)}
        <ThreadRow {thread} agent={agentName(agents, thread.agentId)} />
      {/each}
    </ul>
  </PageSection>
{/if}
