<script lang="ts">
  import type { Face } from "@goodbots/domain/face";
  import { resolve } from "$app/paths";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { needsYou } from "#lib/approvals/needs-you.ts";
  import { offline } from "#lib/page/offline.svelte.ts";
  import { lastFollowed } from "#lib/threads/last-followed.ts";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  interface Props {
    agent: { readonly id: string; readonly name: string; readonly face?: Face | undefined };
  }

  let { agent }: Props = $props();

  const threads = $derived((await listThreads()).filter(({ agentId }) => agentId === agent.id));
  const following = $derived((await lastFollowed()).working);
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
    <AgentFace
      {agent}
      class="mb-3 aspect-square size-auto rounded-xl [image-rendering:pixelated]"
      letter="font-serif text-6xl font-normal sm:text-7xl"
    />
    <span class="truncate text-base font-medium underline-offset-4 group-hover:underline"
      >{agent.name}</span
    >
    {#if waiting > 0}
      <span class="text-brand">{needsYou(waiting)}</span>
    {:else if working && !offline.current}
      <span class="line-clamp-2 wrap-anywhere text-success">Working on {working.title}</span>
    {/if}
  </a>
</li>
