<script lang="ts">
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { afterTries } from "#lib/activity/after-activity.svelte.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import SettingsNav from "#lib/settings/SettingsNav.svelte";
  import AddConnection from "#lib/connections/AddConnection.svelte";
  import ConnectionActions from "#lib/connections/ConnectionActions.svelte";
  import { listToolSources, listUnreadLines } from "#lib/tools/tools.remote.ts";
  import SignIn from "#lib/connections/SignIn.svelte";
  import SourceRow from "#lib/tools/SourceRow.svelte";
  import TryAgain from "#lib/connections/TryAgain.svelte";
  import UnreadLines from "#lib/tools/UnreadLines.svelte";

  afterTries(() => [listToolSources(), listUnreadLines()]);

  const read = $derived(await listToolSources());

  /** The connection you had goodbots try again, with what was wrong. */
  let tried = $state<Pick<(typeof read)[number], "id" | "problems">>();

  const isTried = ({ id, connection }: (typeof read)[number]) =>
    id === tried?.id && connection?.isConnecting === true;

  // What was wrong stays until the try ends: gone and back, it would move the page for nothing.
  const sources = $derived(
    read.map((source) =>
      isTried(source) ? { ...source, problems: tried?.problems ?? [] } : source,
    ),
  );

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

  const isEmpty = $derived(sources.length + unread.length === 0);

  let isAdding = $state(false);

  /** The connection you just added: if it wants you to sign in, that starts by itself, the first time it says so. */
  let added = $state<string>();

  let headline = $state<HTMLElement>();

  const rowOf = (id: string) => `source-${id}`;

  /** Gives the row of `id` the focus. */
  const enter = (id: string) => document.getElementById(rowOf(id))?.focus();

  /** The connection you just added, until its row is there to take the focus. */
  let entering = $state<string>();

  $effect(() => {
    if (entering !== undefined && sources.some(({ id }) => id === entering)) {
      enter(entering);
      entering = undefined;
    }
  });

  // One that works without a sign-in opens none by itself should it want one later.
  $effect(() => {
    const connection = sources.find(({ id }) => id === added)?.connection;

    if (connection && !connection.isConnecting && connection.waitsFor !== "SignIn") {
      added = undefined;
    }
  });

  /** The connection you removed, and the row below it, until its own row leaves. */
  let removed = $state<{ readonly id: string; readonly below: string | undefined }>();

  async function leaving(id: string, act: () => Promise<boolean>) {
    const below = sources[sources.findIndex((source) => source.id === id) + 1]?.id;

    if (await act()) {
      removed = { id, below };
    }
  }

  // Its dialog keeps the focus for as long as its row is there.
  $effect(() => {
    if (removed && !sources.some(({ id }) => id === removed?.id)) {
      const { below } = removed;
      const row = below === undefined ? null : document.getElementById(rowOf(below));

      removed = undefined;
      (row ?? headline)?.focus();
    }
  });
</script>

<PageTitle title="Tools" />
<SettingsNav title="Tools" />

<PageColumn>
  <header class="flex items-center justify-between gap-4">
    <!-- It says how your connections stand, so a change is read aloud. Empty, it takes the focus, which reads it too. -->
    <div aria-live={isEmpty ? undefined : "polite"} class="group-has-data-empty/page:mx-auto">
      <Headline bind:ref={headline}>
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
    </div>
    {#if !isEmpty}
      <Button
        variant="outline"
        class="max-sm:h-11"
        aria-label="Add a connection"
        onclick={() => (isAdding = true)}
      >
        <PlusIcon aria-hidden="true" /><span
          >Add <span class="max-sm:hidden">a connection</span></span
        >
      </Button>
    {/if}
  </header>

  <UnreadLines lines={unread} />

  {#if sources.length > 0}
    <ul class="divide-y text-sm">
      {#each sources as { id, title, connection, tools, limits, problems } (id)}
        {@const waitsFor = connection?.waitsFor}
        {@const wantsSignIn = waitsFor === "SignIn" || waitsFor === "SignInAgain"}
        {@const isTrying = connection?.isConnecting ?? false}
        {#snippet signInButton()}
          <SignIn
            connectionId={id}
            service={connection?.service ?? id}
            address={connection?.address ?? ""}
            isAgain={waitsFor === "SignInAgain"}
            opensAtOnce={id === added}
            onOpened={() => (added = undefined)}
            onSignedIn={() => enter(id)}
          />
        {/snippet}
        {#snippet tryButton()}
          <TryAgain
            connectionId={id}
            {isTrying}
            onTry={() => (tried = { id, problems })}
            onGone={(hadFocus) => {
              if (tried?.id === id) {
                tried = undefined;
              }

              if (hadFocus) {
                enter(id);
              }
            }}
          />
        {/snippet}
        <SourceRow
          id={rowOf(id)}
          name={title}
          address={connection?.address}
          isOn={connection?.isOn}
          isConnecting={connection?.isConnecting}
          {tools}
          {limits}
          problems={wantsSignIn ? [] : problems}
          button={wantsSignIn
            ? signInButton
            : waitsFor === "TryAgain" || (isTrying && tried?.id === id)
              ? tryButton
              : undefined}
        >
          {#snippet actions()}
            {#if connection}
              <ConnectionActions
                connectionId={id}
                isOn={connection.isOn}
                isSignedIn={connection.isSignedIn}
                onRemove={(act) => leaving(id, act)}
                onSignedOut={() => enter(id)}
              />
            {/if}
          {/snippet}
        </SourceRow>
      {/each}
    </ul>
  {:else if isEmpty}
    <EmptyScreen>
      A connection is a service your agents get tools from, such as Linear or GitHub.
      {#snippet action()}
        <Button class="max-sm:h-11" onclick={() => (isAdding = true)}>Add a connection</Button>
      {/snippet}
    </EmptyScreen>
  {/if}

  <AddConnection
    bind:open={isAdding}
    onAdded={(id) => {
      added = id;
      entering = id;
    }}
  />
</PageColumn>
