<script lang="ts">
  import { untrack } from "svelte";
  import { afterNavigate } from "$app/navigation";
  import UnaskedToday from "#lib/activity/UnaskedToday.svelte";
  import BrokenFiles from "#lib/agents/BrokenFiles.svelte";
  import NewAgentForm from "#lib/agents/NewAgentForm.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import ChannelTrouble from "#lib/channels/ChannelTrouble.svelte";
  import { isFirstRun } from "#lib/first-run/is-first-run.ts";
  import FirstRun from "#lib/first-run/FirstRun.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import Offline from "#lib/page/Offline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";
  import RecentThreads from "#lib/threads/RecentThreads.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  const threads = $derived(await listThreads());

  const { agents } = $derived(await listAgents());

  // Read again only as you come here: the box you write your first message in stays until it opens the thread.
  let isStarting = $state(untrack(() => isFirstRun({ agents, threads })));

  afterNavigate(() => {
    isStarting = isFirstRun({ agents, threads });
  });

  let headline = $state<HTMLElement>();
</script>

<svelte:head><title>goodbots</title></svelte:head>

<PageBar title="Home" />

<PageColumn>
  {#if isStarting}
    <FirstRun />
  {:else}
    <div class="grid grid-cols-1 gap-8 max-sm:gap-6">
      {#if agents.length === 0}
        <Headline bind:ref={headline}>No agent works for you</Headline>
        <BrokenFiles />
        <NewAgentForm />
      {:else}
        <Headline bind:ref={headline}>What should we work on?</Headline>
        <NewThreadBox />
      {/if}
    </div>

    <Offline />
    <ChannelTrouble />
    <WaitingOnYou {headline} />
    <UnaskedToday />
    <RecentThreads />
  {/if}
</PageColumn>
