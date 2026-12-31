<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import { agentShown } from "#lib/agents/agent-name.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import PageSection from "#lib/page/PageSection.svelte";
  import { showMore } from "#lib/page/show-more.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import ThreadRow from "#lib/threads/ThreadRow.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";
  import Rows from "#lib/page/Rows.svelte";

  /** How many it shows before you ask for all. */
  const few = 5;

  const all = $derived(await listThreads());

  // The newest started: nothing stores when a thread was last used.
  const threads = $derived(all.slice(0, page.state.shown ?? few));

  const { agents } = $derived(await listAgents());
  const projects = $derived(await listProjects());

  let list = $state<HTMLElement>();

  /** The button goes, so the keyboard goes on from the first thread added. */
  async function showAll() {
    await showMore(all.length);

    list?.querySelectorAll("a")[few]?.focus();
  }
</script>

{#if threads.length > 0}
  <PageSection title="Pick up where you left off">
    <div bind:this={list}>
      <Rows>
        {#each threads as thread (thread.id)}
          <ThreadRow
            {thread}
            agent={agentShown(agents, thread.agentId)}
            project={projects.find(({ id }) => id === thread.projectId)?.title}
          />
        {/each}
      </Rows>
    </div>
    {#if all.length > threads.length}
      <!-- Elsewhere the sidebar lists them all. -->
      <Button
        variant="ghost"
        class="-ml-2.5 justify-self-start text-muted-foreground md:hidden"
        onclick={showAll}>Show all {all.length}</Button
      >
    {/if}
  </PageSection>
{/if}
