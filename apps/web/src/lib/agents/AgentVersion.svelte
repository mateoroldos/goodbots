<script lang="ts">
  import { versionDiff } from "#lib/agents/agents.remote.ts";
  import VersionDiff from "#lib/agents/VersionDiff.svelte";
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

  let isRead = $state(false);
  let isReading = $state(false);
  let hasFailed = $state(false);

  /** Reads what it changed once you open it, and before it shows, so a failure leaves the page as it is. */
  async function read() {
    if (isRead || isReading) {
      return;
    }

    isReading = true;
    hasFailed = false;

    try {
      // Kit keeps a read that failed: each time you open it reads again.
      const diff = versionDiff({ agentId, versionId: version.id });
      await diff.refresh();
      await diff;

      isRead = true;
    } catch {
      hasFailed = true;
    } finally {
      isReading = false;
    }
  }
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
  <details ontoggle={(event) => event.currentTarget.open && void read()}>
    <summary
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
    {#if isReading}
      <div class="mt-3"><Waiting>Reading what it changed</Waiting></div>
    {/if}
    {#if hasFailed}
      <p role="alert" class="mt-3 text-destructive">
        Couldn't read what it changed. Open it again.
      </p>
    {/if}
    {#if isRead}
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
    {/if}
  </details>
</li>
