<script lang="ts">
  import { countSince } from "#lib/activity/activity.remote.ts";
  import ActivityList from "#lib/activity/ActivityList.svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { midnight } from "#lib/activity/days.ts";
  import { followInstall } from "#lib/threads/threads.remote.ts";
  import { clock } from "#lib/time/clock.svelte.ts";

  const time = clock();
  const dayStart = $derived(midnight(time.now));

  // Before the read below, so a change while it loads reads it again.
  const followed = $derived(await followInstall());

  afterActivity(
    () => followed,
    () => [countSince(dayStart)],
  );

  const today = $derived(await countSince(dayStart));
</script>

<div class="mx-auto grid max-w-2xl grid-cols-1 gap-8 px-8 py-16 max-sm:px-5 max-sm:py-6">
  <h1 class="font-serif text-3xl tracking-tight text-balance">
    {#if today === 0}
      Nothing happened today
    {:else if today === 1}
      One thing happened today
    {:else}
      {today} things happened today
    {/if}
  </h1>

  <ActivityList />
</div>
