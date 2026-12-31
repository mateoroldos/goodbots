<script lang="ts">
  import { resolve } from "$app/paths";
  import { activity, countSince } from "#lib/activity/activity.remote.ts";
  import ActivityList from "#lib/activity/ActivityList.svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { midnight } from "#lib/activity/days.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { clock } from "#lib/time/clock.ts";

  const newest = { count: 1, unasked: false };
  const newestUnasked = { count: 1, unasked: true };

  const dayStart = $derived(midnight(clock.now));

  // Before the read below, so a change while it loads reads it again.
  afterActivity(() => [countSince(dayStart), activity(newest), activity(newestUnasked)]);

  const today = $derived(await countSince(dayStart));
  const hasAny = $derived((await activity(newest)).lines.length > 0);
  const hasUnasked = $derived((await activity(newestUnasked)).lines.length > 0);
</script>

<PageTitle title="Activity" />
<PageBar title="Activity" />

<PageColumn>
  <div class="grid gap-2">
    <Headline>
      {#if !hasAny}
        Nothing has happened yet
      {:else if today === 0}
        Nothing happened today
      {:else if today === 1}
        One thing happened today
      {:else}
        {today} things happened today
      {/if}
    </Headline>
    {#if hasUnasked}
      <p class="text-sm">
        <a
          href={resolve("/activity/unasked")}
          class="text-muted-foreground hover:text-foreground hover:underline max-sm:inline-block max-sm:py-3"
          >Went ahead without asking</a
        >
      </p>
    {/if}
  </div>

  <ActivityList />
</PageColumn>
