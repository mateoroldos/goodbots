<script lang="ts">
  import { page } from "$app/state";
  import { agentName } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import { countWords } from "#lib/text/count-words.ts";
  import ThreadRow from "#lib/threads/ThreadRow.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  const project = $derived(await getProject(page.params.projectId ?? ""));

  // Kept current by the app's layout, with what waits in them.
  const threads = $derived(
    (await listThreads()).filter(({ projectId }) => projectId === project.id),
  );

  const waiting = $derived(await waitingOnYou());
  const { agents } = $derived(await listAgents());

  const needing = $derived(
    threads.filter(({ id }) => waiting.some(({ thread }) => thread?.id === id)).length,
  );
</script>

<PageTitle title="Threads, {project.title}" />

<PageColumn isWide>
  <Headline>
    {#if needing > 0}
      {countWords(needing)} {needing === 1 ? "thread needs" : "threads need"} you
    {:else if threads.length === 0}
      No threads yet
    {:else}
      {countWords(threads.length)} {threads.length === 1 ? "thread" : "threads"}
    {/if}
  </Headline>

  {#if threads.length === 0}
    <EmptyScreen isAlone={false}
      >Write below to start one. Every thread of this project shows here.</EmptyScreen
    >
  {:else}
    <ul aria-label="Threads" class="divide-y text-sm">
      {#each threads as thread (thread.id)}
        <ThreadRow {thread} agent={agentName(agents, thread.agentId)} />
      {/each}
    </ul>
  {/if}
</PageColumn>
