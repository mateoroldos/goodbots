<script lang="ts">
  import { afterTurns } from "#lib/activity/after-activity.svelte.ts";
  import { offline } from "#lib/page/offline.svelte.ts";
  import ThreadFailed from "#lib/projects/ThreadFailed.svelte";
  import ThreadWorking from "#lib/projects/ThreadWorking.svelte";
  import { projectWork } from "#lib/projects/projects.remote.ts";
  import { followInstall } from "#lib/threads/threads.remote.ts";

  interface Props {
    projectId: string;
    /** The page's own headline, which takes the focus once you stopped an agent. */
    headline: HTMLElement | undefined;
  }

  let { projectId, headline }: Props = $props();

  // Before the read below, so a change while it loads reads it again.
  afterTurns(() => [projectWork(projectId)]);

  const { working, failed } = $derived(await projectWork(projectId));
  const followed = $derived(await followInstall());

  // One that stopped leaves at once, not when the page has read it. Offline, nobody knows who works, and Stop stops none.
  const atWork = $derived(
    offline.current ? [] : working.filter(({ threadId }) => followed.working.includes(threadId)),
  );
</script>

{#if atWork.length > 0 || failed.length > 0}
  <!-- Each has a line of its own, as you stop one thread and the others work on. -->
  <ul aria-label="Agents at work, and what failed" class="grid grid-cols-1 gap-2 text-sm">
    {#each atWork as work (work.threadId)}
      <ThreadWorking
        {work}
        doing={followed.drafts[work.threadId]?.doing}
        onstopped={() => headline?.focus()}
      />
    {/each}
    {#each failed as failure (failure.threadId)}
      <ThreadFailed {failure} />
    {/each}
  </ul>
{/if}
