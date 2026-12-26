<script lang="ts">
  import { versionDiff } from "#lib/agents/agents.remote.ts";
  import VersionDiff from "#lib/agents/VersionDiff.svelte";
  import NotRead from "#lib/page/NotRead.svelte";
  import Waiting from "#lib/page/Waiting.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    agentId: string;
    version: {
      readonly id: string;
      readonly message: string;
      readonly author: string;
      readonly at: string;
    };
    isInUse: boolean;
    /** The version being restored, this one or another. */
    restoring: string | undefined;
    /** What restoring this one had to say. */
    said: { readonly text: string; readonly failed: boolean } | undefined;
    onrestore: () => void;
  }

  let { agentId, version, isInUse, restoring, said, onrestore }: Props = $props();

  const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  /** What it changed is read once you open it. */
  let isOpened = $state(false);

  let summary = $state<HTMLElement>();
</script>

<!-- A dot for each version, on one line from the newest to the oldest shown. -->
<li
  class="relative pb-5 pl-6 before:absolute before:top-2 before:-bottom-2 before:left-1 before:border-l before:border-border last:pb-0 last:before:hidden"
>
  <span
    aria-hidden="true"
    class={[
      "absolute top-1.5 left-0 z-10 size-2.25 rounded-full border",
      isInUse ? "border-foreground bg-foreground" : "border-muted-foreground/50 bg-popover",
    ]}
  ></span>
  <details ontoggle={(event) => event.currentTarget.open && (isOpened = true)}>
    <summary
      bind:this={summary}
      class="group grid cursor-pointer list-none gap-0.5 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span class="flex items-baseline gap-3">
        <span class="min-w-0 flex-1 wrap-anywhere underline-offset-4 group-hover:underline"
          >{version.message}</span
        >
        {#if isInUse}
          <span class="shrink-0 text-xs font-medium text-success">In use</span>
        {/if}
      </span>
      <span class="text-xs text-muted-foreground">
        {version.author},
        <time datetime={version.at} class="tabular-nums">{when.format(new Date(version.at))}</time>
      </span>
    </summary>
    {#if isOpened}
      <svelte:boundary>
        <VersionDiff {agentId} versionId={version.id} />
        <div class="mt-3 flex flex-wrap items-center gap-3">
          {#if !isInUse}
            <WorkButton
              variant="outline"
              size="sm"
              class="max-sm:h-11"
              isWorking={restoring === version.id}
              isBlocked={restoring !== undefined}
              onclick={onrestore}>Restore this version</WorkButton
            >
          {/if}
          {#if said}
            <p
              role={said.failed ? "alert" : "status"}
              class={said.failed ? "text-destructive" : "text-muted-foreground"}
            >
              {said.text}
            </p>
          {/if}
        </div>

        {#snippet pending()}
          <div class="mt-3"><Waiting>Reading what it changed</Waiting></div>
        {/snippet}

        {#snippet failed(_, reset)}
          <div class="mt-3">
            <NotRead
              queries={() => [versionDiff({ agentId, versionId: version.id })]}
              onread={() => {
                summary?.focus();
                reset();
              }}>Couldn't read what it changed.</NotRead
            >
          </div>
        {/snippet}
      </svelte:boundary>
    {/if}
  </details>
</li>
