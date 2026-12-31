<script lang="ts">
  import { agentShown } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import PageSection from "#lib/page/PageSection.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import ThreadRow from "#lib/threads/ThreadRow.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";
  import Rows from "#lib/page/Rows.svelte";

  // The newest started: nothing stores when a thread was last used.
  const threads = $derived((await listThreads()).slice(0, 5));

  const { agents } = $derived(await listAgents());
  const projects = $derived(await listProjects());
</script>

{#if threads.length > 0}
  <PageSection title="Pick up where you left off">
    <Rows>
      {#each threads as thread (thread.id)}
        <ThreadRow
          {thread}
          agent={agentShown(agents, thread.agentId)}
          project={projects.find(({ id }) => id === thread.projectId)?.title}
        />
      {/each}
    </Rows>
  </PageSection>
{/if}
