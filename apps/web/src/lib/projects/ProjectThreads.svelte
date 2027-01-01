<script lang="ts">
  import { resolve } from "$app/paths";
  import { agentShown } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import BoardCard from "#lib/projects/BoardCard.svelte";
  import ThreadRow from "#lib/threads/ThreadRow.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";
  import Rows from "#lib/page/Rows.svelte";

  let { projectId }: { projectId: string } = $props();

  /** How many it shows before it sends you to their tab. */
  const most = 5;

  const threads = $derived(
    (await listThreads()).filter((thread) => thread.projectId === projectId),
  );

  const { agents } = $derived(await listAgents());
</script>

{#if threads.length > 0}
  <BoardCard title="Threads">
    <Rows>
      {#each threads.slice(0, most) as thread (thread.id)}
        <ThreadRow {thread} agent={agentShown(agents, thread.agentId)} />
      {/each}
    </Rows>
    {#if threads.length > most}
      <a
        href={resolve("/projects/[projectId]/threads", { projectId })}
        class="mt-1 justify-self-start rounded-sm py-1.5 text-sm font-medium text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-md:py-3"
        >All {threads.length} threads</a
      >
    {/if}
  </BoardCard>
{/if}
