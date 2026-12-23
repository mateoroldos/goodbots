<script lang="ts">
  import PageSection from "#lib/page/PageSection.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import ThreadRow from "#lib/threads/ThreadRow.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  let { agentId }: { agentId: string } = $props();

  const threads = $derived((await listThreads()).filter((thread) => thread.agentId === agentId));
  const projects = $derived(await listProjects());
</script>

{#if threads.length > 0}
  <PageSection title="Threads">
    <ul class="divide-y text-sm">
      {#each threads as thread (thread.id)}
        <ThreadRow {thread} project={projects.find(({ id }) => id === thread.projectId)?.title} />
      {/each}
    </ul>
  </PageSection>
{/if}
