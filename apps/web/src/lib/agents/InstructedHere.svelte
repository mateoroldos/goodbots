<script lang="ts">
  import PencilSimpleIcon from "phosphor-svelte/lib/PencilSimpleIcon";
  import { resolve } from "$app/paths";
  import { action } from "#lib/action.svelte.ts";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { agentVersions, undoVersion } from "#lib/agents/agents.remote.ts";
  import VersionDiff from "#lib/agents/VersionDiff.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import { conversation } from "#lib/threads/threads.remote.ts";

  /** The version the thread's agent made of its own file. */
  let { threadId, versionId }: { threadId: string; versionId: string } = $props();

  const agentId = $derived((await conversation(threadId)).agentId);

  // Its file can change anywhere, and only its last change can be undone.
  afterActivity(() => [agentVersions({ agentId, after: undefined })]);

  const { versions } = $derived(await agentVersions({ agentId, after: undefined }));
  const isLast = $derived(versions[0]?.id === versionId);

  let isUndone = $state(false);
  let box = $state<HTMLElement>();

  const undoing = action(async () => {
    // Before the answer, as undoing makes a later version, which reads as another change.
    isUndone = true;
    // The button goes with what it did.
    box?.focus();

    try {
      await undoVersion({ agentId, versionId });
    } catch (error) {
      isUndone = false;

      throw error;
    }
  });
</script>

<!-- Where it happened, so what an agent follows from now on shows in full, and takes one press to undo. -->
<section
  bind:this={box}
  tabindex="-1"
  class="grid grid-cols-1 gap-2 rounded-xl border px-4 py-3 shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
  <div class="flex min-h-8 items-center gap-3 max-sm:min-h-11">
    <h2 class="flex flex-1 items-center gap-2 text-xs font-medium text-muted-foreground">
      <PencilSimpleIcon aria-hidden="true" class="size-4" />Changed its instructions
    </h2>
    {#if isUndone}
      <span role="status" class="text-xs text-muted-foreground">Undone</span>
    {:else if isLast}
      <WorkButton
        variant="ghost"
        size="sm"
        class="-mr-2.5 text-muted-foreground max-sm:h-11"
        aria-label="Undo: changed its instructions"
        isWorking={undoing.isWorking}
        onclick={undoing.run}>Undo</WorkButton
      >
    {/if}
  </div>
  <VersionDiff {agentId} {versionId} isInBox />
  {#if !isUndone && !isLast}
    <p class="text-xs text-muted-foreground">
      Not its latest version any more. See <a
        href={resolve("/agents/[agentId]", { agentId })}
        class="underline underline-offset-4 hover:text-foreground">its versions</a
      >.
    </p>
  {/if}
  {#if undoing.failure !== undefined}
    <p role="alert" class="text-sm text-destructive">{undoing.failure}</p>
  {/if}
</section>
