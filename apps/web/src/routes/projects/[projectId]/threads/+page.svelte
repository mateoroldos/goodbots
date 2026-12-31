<script lang="ts">
  import { untrack } from "svelte";
  import { page } from "$app/state";
  import { agentShown } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import ThreadRow from "#lib/threads/ThreadRow.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";
  import Rows from "#lib/page/Rows.svelte";

  const project = $derived(await getProject(page.params.projectId ?? ""));

  // Kept current by the app's layout, with what waits in them.
  const threads = $derived(
    (await listThreads()).filter(({ projectId }) => projectId === project.id),
  );

  const waiting = $derived(await waitingOnYou());

  // Those that need you come first, as they did when the page opened, so nothing slides under the pointer.
  const projectId = $derived(page.params.projectId);

  const first = $derived.by(() => {
    void projectId;

    return untrack(() => new Set(waiting.map(({ thread }) => thread?.id)));
  });

  const sorted = $derived(
    threads.toSorted((one, other) => Number(first.has(other.id)) - Number(first.has(one.id))),
  );

  const { agents } = $derived(await listAgents());

  const needing = $derived(
    threads.filter(({ id }) => waiting.some(({ thread }) => thread?.id === id)).length,
  );
</script>

<PageTitle title="Threads, {project.title}" />

<PageColumn isWide>
  <Headline>
    {#if needing > 0}
      {needing === 1 ? "One thread needs you" : `${needing} threads need you`}
    {:else if threads.length === 0}
      No threads yet
    {:else}
      {threads.length === 1 ? "One thread" : `${threads.length} threads`}
    {/if}
  </Headline>

  {#if threads.length === 0}
    <EmptyScreen isAlone={false}
      >Write below to start one. Every thread of this project shows here.</EmptyScreen
    >
  {:else}
    <Rows label="Threads">
      {#each sorted as thread (thread.id)}
        <ThreadRow {thread} agent={agentShown(agents, thread.agentId)} />
      {/each}
    </Rows>
  {/if}
</PageColumn>
