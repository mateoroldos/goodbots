<script lang="ts">
  import { untrack } from "svelte";
  import { page } from "$app/state";
  import { activity } from "#lib/activity/activity.remote.ts";
  import ActivityLine from "#lib/activity/ActivityLine.svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { byDay } from "#lib/activity/days.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import { showMore } from "#lib/page/show-more.ts";
  import { clock } from "#lib/time/clock.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import Failure from "#lib/page/Failure.svelte";
  import Rows from "#lib/page/Rows.svelte";
  import PageSection from "#lib/page/PageSection.svelte";

  /** Whether it lists only what agents went ahead with without asking you. */
  let { unasked = false }: { unasked?: boolean } = $props();

  const step = 50;

  const count = $derived(page.state.shown ?? step);

  let isReading = $state(false);

  // Before the read below, so a change while it loads reads it again.
  afterActivity(
    // The longer list on its way would miss a change. Untracked, as "Show earlier" reads that list itself.
    () =>
      untrack(() => [
        activity({ count, unasked }),
        ...(isReading ? [activity({ count: count + step, unasked })] : []),
      ]),
  );

  // One list, read whole, so an older line changes too, such as a request decided elsewhere.
  const shown = $derived(await activity({ count, unasked }));

  let hasFailed = $state(false);

  async function showEarlier() {
    isReading = true;
    hasFailed = false;

    try {
      // Read before it shows, so a failure leaves the page as it is. Kit keeps a read that failed: each press reads again.
      const longer = activity({ count: count + step, unasked });
      await longer.refresh();
      await longer;

      await showMore(count + step);
    } catch {
      hasFailed = true;
    } finally {
      isReading = false;
    }
  }
</script>

{#if shown.lines.length === 0}
  {#if unasked}
    <p class="text-sm text-muted-foreground">
      What agents change outside goodbots without asking you shows here, whether or not it worked.
    </p>
  {:else}
    <EmptyScreen>What you and your agents change shows here, with who did it and when.</EmptyScreen>
  {/if}
{/if}

{#each byDay(shown.lines, clock.now) as [day, lines] (day)}
  <PageSection title={day}>
    <Rows isOrdered>
      {#each lines as line (line.id)}
        <ActivityLine {line} />
      {/each}
    </Rows>
  </PageSection>
{/each}

{#if shown.hasMore}
  <div class="grid justify-items-start gap-2">
    <WorkButton
      variant="ghost"
      size="sm"
      class="-ml-2.5 text-muted-foreground"
      isWorking={isReading}
      onclick={showEarlier}>Show earlier</WorkButton
    >
    <Failure why={hasFailed ? "Couldn't read what happened before. Try again." : undefined} />
  </div>
{:else if count > step}
  <!-- The button goes with the last page, so the keyboard stays with what replaced it. -->
  <p
    {@attach (end) => end.focus({ preventScroll: true })}
    tabindex="-1"
    class="text-xs text-muted-foreground outline-none"
  >
    That's all of it.
  </p>
{/if}
