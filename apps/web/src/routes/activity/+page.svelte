<script lang="ts">
  import { countSince } from "#lib/activity/activity.remote.ts";
  import ActivityList from "#lib/activity/ActivityList.svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { midnight } from "#lib/activity/days.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { followInstall } from "#lib/threads/threads.remote.ts";
  import { clock } from "#lib/time/clock.ts";

  const dayStart = $derived(midnight(clock.now));

  // Before the read below, so a change while it loads reads it again.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => [countSince(dayStart)],
  );

  const today = $derived(await countSince(dayStart));
</script>

<PageTitle title="Activity" />

<PageColumn>
  <Headline>
    {#if today === 0}
      Nothing happened today
    {:else if today === 1}
      One thing happened today
    {:else}
      {today} things happened today
    {/if}
  </Headline>

  <ActivityList />
</PageColumn>
