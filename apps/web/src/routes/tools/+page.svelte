<script lang="ts">
  import { afterTries } from "#lib/activity/after-activity.svelte.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { listToolSources, listUnreadLines } from "#lib/tools/tools.remote.ts";
  import SourceRow from "#lib/tools/SourceRow.svelte";
  import UnreadLines from "#lib/tools/UnreadLines.svelte";

  afterTries(() => [listToolSources(), listUnreadLines()]);

  const sources = $derived(await listToolSources());
  const unread = $derived(await listUnreadLines());

  const connections = $derived(sources.filter(({ connection }) => connection));
  const used = $derived(connections.filter(({ connection }) => connection?.isOn).length);

  const wrong = $derived(
    unread.filter(({ isConnection }) => isConnection).length +
      connections.filter(({ problems }) => problems.length > 0).length,
  );

  const areYoursWrong = $derived(
    sources.some(({ connection, problems }) => !connection && problems.length > 0),
  );
</script>

<PageTitle title="Tools" />

<PageColumn>
  <Headline>
    {#if wrong > 0}
      {wrong === 1 ? "One connection" : `${wrong} connections`}
      {areYoursWrong ? "and your tools need you" : wrong === 1 ? "needs you" : "need you"}
    {:else if areYoursWrong}
      Your tools need you
    {:else if unread.length > 0}
      goodbots.yaml needs you
    {:else if sources.length === 0}
      No connections yet
    {:else if used > 0}
      Your agents use {used === 1 ? "one connection" : `${used} connections`}
    {:else if connections.length > 0}
      Your connections are off
    {:else}
      Your agents use your own tools
    {/if}
  </Headline>

  <UnreadLines lines={unread} />

  {#if sources.length > 0}
    <ul class="divide-y text-sm">
      {#each sources as { id, title, connection, tools, limits, problems } (id)}
        <SourceRow
          name={title}
          address={connection?.address}
          isOn={connection?.isOn}
          isConnecting={connection?.isConnecting}
          {tools}
          {limits}
          {problems}
        />
      {/each}
    </ul>
  {:else if unread.length === 0}
    <EmptyScreen>
      Name one under <code class="font-mono text-foreground">connections:</code> in
      <code class="font-mono text-foreground">goodbots.yaml</code>, and what it gives your agents
      shows here.
    </EmptyScreen>
  {/if}
</PageColumn>
