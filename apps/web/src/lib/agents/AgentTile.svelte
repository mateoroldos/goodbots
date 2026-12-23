<script lang="ts">
  import { resolve } from "$app/paths";
  import AgentInitial from "#lib/agents/AgentInitial.svelte";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { needsYou } from "#lib/approvals/needs-you.ts";
  import { followInstall, listThreads } from "#lib/threads/threads.remote.ts";

  let { agent }: { agent: { readonly id: string; readonly name: string } } = $props();

  const threads = $derived((await listThreads()).filter(({ agentId }) => agentId === agent.id));
  const following = $derived((await followInstall()).working);
  const approvals = $derived(await waitingOnYou());

  const working = $derived(threads.find(({ id }) => following.includes(id)));

  const waiting = $derived(
    approvals.filter(({ thread }) => threads.some(({ id }) => id === thread?.id)).length,
  );
</script>

<li class="min-w-0">
  <a
    href={resolve("/agents/[agentId]", { agentId: agent.id })}
    class="group grid rounded-xl text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    <AgentInitial
      name={agent.name}
      class="mb-3 aspect-square size-auto rounded-xl font-serif text-6xl font-normal sm:text-7xl"
    />
    <span class="truncate text-base font-medium underline-offset-4 group-hover:underline"
      >{agent.name}</span
    >
    {#if waiting > 0}
      <span class="text-brand">{needsYou(waiting)}</span>
    {:else if working}
      <span class="line-clamp-2 wrap-anywhere text-success">Working on {working.title}</span>
    {/if}
  </a>
</li>
