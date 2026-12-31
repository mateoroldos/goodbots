<script lang="ts">
  import { afterDates } from "#lib/activity/after-activity.svelte.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { schedulesHeadline } from "#lib/schedules/schedule-words.ts";
  import ScheduleParts from "#lib/schedules/ScheduleParts.svelte";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";
  import { yourTimezone } from "#lib/time/timezone.remote.ts";
  import YourTimezone from "#lib/time/YourTimezone.svelte";

  afterDates(() => [listSchedules(), yourTimezone()]);

  const { coming, paused, ended } = $derived(await listSchedules());

  const headline = $derived(schedulesHeadline({ coming, paused, ended }));

  const isEmpty = $derived(coming.length + paused.length + ended.length === 0);
</script>

<PageTitle title="Schedules" />
<PageBar title="Schedules" />

<PageColumn>
  {#if isEmpty}
    <Headline>{headline}</Headline>
    <EmptyScreen
      >Ask an agent for work to do later, such as “tomorrow at 9, remind me to call the hotel” or
      “every weekday at 7, check my trip”. What came back shows here.</EmptyScreen
    >
    <YourTimezone kept={0} />
  {:else}
    <header class="grid gap-3">
      <Headline>{headline}</Headline>
      <YourTimezone kept={coming.length + paused.length} />
    </header>
  {/if}

  <ScheduleParts {coming} {paused} {ended} />
</PageColumn>
