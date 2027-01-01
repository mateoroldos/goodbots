<script lang="ts">
  import { resolve } from "$app/paths";
  import type { ComponentProps } from "svelte";
  import AgentName from "#lib/agents/AgentName.svelte";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { offline } from "#lib/page/offline.svelte.ts";
  import type { listThreads } from "#lib/threads/threads.remote.ts";
  import { lastFollowed } from "#lib/threads/last-followed.ts";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    thread: Pick<
      Awaited<ReturnType<typeof listThreads>>[number],
      "id" | "title" | "startedAt" | "hasFailed"
    >;
    /** Its agent, where the page doesn't say it. */
    agent?: ComponentProps<typeof AgentName>["agent"];
    /** Its project's title, where the page doesn't say it. */
    project?: string | undefined;
  }

  let { thread, agent, project }: Props = $props();

  const waiting = $derived(await waitingOnYou());
  const working = $derived((await lastFollowed()).working);
</script>

<li>
  <a
    href={resolve("/threads/[threadId]", { threadId: thread.id })}
    class="group flex items-baseline gap-x-4 gap-y-0.5 rounded-sm py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:grid"
  >
    <span class="min-w-0 flex-1 truncate">
      <span class="font-medium underline-offset-4 group-hover:underline">{thread.title}</span>
      {#if agent !== undefined}
        <span class="ml-1.5 text-muted-foreground"><AgentName {agent} /></span>
      {/if}
    </span>
    <span class="flex items-baseline gap-4 text-xs text-muted-foreground">
      {#if waiting.some((approval) => approval.thread?.id === thread.id)}
        <span class="shrink-0 font-medium text-brand">Needs you</span>
      {:else if working.includes(thread.id)}
        <!-- Offline, nobody knows whether it still does. -->
        {#if !offline.current}<span class="shrink-0 font-medium text-success">Working</span>{/if}
      {:else if thread.hasFailed}
        <span class="shrink-0 font-medium text-destructive">Failed</span>
      {/if}
      {#if project !== undefined}
        <span class="max-w-40 truncate">{project}</span>
      {/if}
      <span class="w-8 shrink-0 sm:text-right"><Age at={thread.startedAt} /></span>
    </span>
  </a>
</li>
