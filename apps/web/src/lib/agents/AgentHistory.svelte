<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { settled, untrack } from "svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { agentVersions, listAgents, restoreVersion } from "#lib/agents/agents.remote.ts";
  import AgentVersion from "#lib/agents/AgentVersion.svelte";
  import { attempt } from "#lib/attempt.ts";
  import { followInstall } from "#lib/threads/threads.remote.ts";

  let { agentId }: { agentId: string } = $props();

  // A version restored in another tab shows too. Before the read below, so a change while it loads reads it again.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => [agentVersions({ agentId, after: undefined })],
  );

  const first = $derived(await agentVersions({ agentId, after: undefined }));
  const newest = $derived(first.versions[0]?.id);

  /** What was read last. History only grows at its start, so older versions stay as they were. */
  let read = $state.raw<Awaited<ReturnType<typeof agentVersions>>>({
    versions: [],
    hasMore: false,
  });

  /** The first page, and what was read after its last version: a new version leaves the list as long as it was. */
  const shown = $derived.by(() => {
    const end = read.versions.findIndex(({ id }) => id === first.versions.at(-1)?.id);
    const older = end === -1 ? [] : read.versions.slice(end + 1);

    return older.length === 0
      ? first
      : { versions: [...first.versions, ...older], hasMore: read.hasMore };
  });

  $effect(() => {
    void first;
    read = untrack(() => shown);
  });

  /** The newest, as long as the agent has its file. */
  const inUse = $derived(
    (await listAgents()).some(({ id }) => id === agentId) ? newest : undefined,
  );

  let list = $state<HTMLElement>();
  let isReading = $state(false);
  let hasFailed = $state(false);

  async function showOlder() {
    const last = shown.versions.at(-1)?.id;

    if (isReading || last === undefined) {
      return;
    }

    isReading = true;
    hasFailed = false;

    try {
      // Read before it shows, so a failure leaves the page as it is. Kit keeps a read that failed: each press reads again.
      const older = agentVersions({ agentId, after: last });
      await older.refresh();

      const { versions, hasMore } = await older;
      const added = shown.versions.length;

      read = { versions: [...shown.versions, ...versions], hasMore };
      await settled();

      // The button can go with the last page, so the keyboard goes on from the first version added.
      list?.children[added]?.querySelector("summary")?.focus();
    } catch {
      hasFailed = true;
    } finally {
      isReading = false;
    }
  }

  /** The version being restored, and what the last restore has to say, by version. */
  let restoring = $state<string>();
  let said = $state<{ versionId: string; text: string; failed: boolean }>();

  async function restore(versionId: string) {
    if (restoring !== undefined) {
      return;
    }

    restoring = versionId;
    said = undefined;

    let text = "";

    const refused = await attempt(async () => {
      text = (await restoreVersion({ agentId, versionId }))
        ? "Restored, as a new version."
        : "The file already reads as this version.";
    }, "Restore again");

    said = { versionId, text: refused ?? text, failed: refused !== undefined };
    restoring = undefined;
  }
</script>

{#if shown.versions.length === 0}
  <p class="text-sm text-muted-foreground">No version of this agent's file yet.</p>
{:else}
  <ol bind:this={list} class="text-sm">
    {#each shown.versions as version (version.id)}
      <AgentVersion
        {agentId}
        {version}
        isInUse={version.id === inUse}
        {restoring}
        said={said?.versionId === version.id ? said : undefined}
        onrestore={() => restore(version.id)}
      />
    {/each}
  </ol>
  {#if hasFailed}
    <p role="alert" class="mt-5 ml-6 text-sm text-destructive">
      Couldn't read older versions. Try again.
    </p>
  {/if}
  {#if shown.hasMore}
    <Button
      variant="outline"
      class="mt-5 ml-6 aria-disabled:opacity-50 max-sm:h-11"
      aria-disabled={isReading}
      onclick={showOlder}>Older versions</Button
    >
  {/if}
{/if}
