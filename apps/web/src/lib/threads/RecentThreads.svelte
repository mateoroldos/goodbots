<script lang="ts">
  import { resolve } from "$app/paths";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";
  import Age from "#lib/time/Age.svelte";

  // The newest started: nothing stores when a thread was last used.
  const threads = $derived((await listThreads()).slice(0, 5));

  const agents = $derived(await listAgents());
  const projects = $derived(await listProjects());
  const waiting = $derived(await waitingOnYou());
  const working = $derived((await followInstall()).working);
</script>

{#if threads.length > 0}
  <section aria-labelledby="recent" class="grid grid-cols-1 gap-1">
    <h2 id="recent" class="text-xs font-medium text-muted-foreground">
      Pick up where you left off
    </h2>
    <ul class="divide-y text-sm">
      {#each threads as { id, title, agentId, projectId, startedAt } (id)}
        {@const project = projects.find((one) => one.id === projectId)}
        <li>
          <a
            href={resolve("/threads/[threadId]", { threadId: id })}
            class="group flex items-baseline gap-x-4 gap-y-0.5 rounded-sm py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:grid"
          >
            <span class="min-w-0 flex-1 truncate">
              <span class="font-medium underline-offset-4 group-hover:underline">{title}</span>
              <span class="ml-1 text-muted-foreground"
                >{agents.find((agent) => agent.id === agentId)?.name ?? agentId}</span
              >
            </span>
            <span class="flex items-baseline gap-4 text-xs text-muted-foreground">
              {#if waiting.some(({ thread }) => thread?.id === id)}
                <span class="shrink-0 font-medium text-brand">Needs you</span>
              {:else if working.includes(id)}
                <span class="shrink-0 font-medium text-success">Working</span>
              {/if}
              {#if project}
                <span class="max-w-40 truncate">{project.title}</span>
              {/if}
              <span class="w-8 shrink-0 sm:text-right"><Age at={startedAt} /></span>
            </span>
          </a>
        </li>
      {/each}
    </ul>
  </section>
{/if}
