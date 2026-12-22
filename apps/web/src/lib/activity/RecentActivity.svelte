<script lang="ts">
  import CallLine from "#lib/approvals/CallLine.svelte";
  import AgentText from "#lib/text/AgentText.svelte";
  import { recentActivity } from "#lib/activity/activity.remote.ts";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { followInstall } from "#lib/threads/threads.remote.ts";

  const lines = $derived(await recentActivity());

  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => void recentActivity().refresh(),
  );

  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

  /** The time for today's entries, the day for older ones, in your time zone. */
  const whenOf = (iso: string) => {
    const at = new Date(iso);

    return at.toDateString() === new Date().toDateString() ? time.format(at) : day.format(at);
  };
</script>

<section aria-labelledby="activity" class="grid content-start gap-3">
  <h2 id="activity" class="text-sm font-medium text-muted-foreground">Activity</h2>
  {#if lines.length === 0}
    <p class="text-sm text-muted-foreground">What you and your agents change shows here.</p>
  {:else}
    <ol class="grid gap-3 text-sm">
      {#each lines as line (line.id)}
        <li class="grid gap-0.5">
          <p class="text-pretty wrap-anywhere">
            <AgentText text={line.text} />{#if line.call}: <CallLine call={line.call} />{/if}
          </p>
          {#if line.why}
            <p class="text-xs text-pretty wrap-anywhere text-muted-foreground">
              <AgentText text={line.why} />
            </p>
          {/if}
          <time datetime={line.at} class="text-xs text-muted-foreground tabular-nums"
            >{whenOf(line.at)}</time
          >
        </li>
      {/each}
    </ol>
  {/if}
</section>
