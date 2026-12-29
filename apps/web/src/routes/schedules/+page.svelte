<script lang="ts">
  import { afterDates } from "#lib/activity/after-activity.svelte.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { schedulesHeadline } from "#lib/schedules/schedule-words.ts";
  import ScheduleParts from "#lib/schedules/ScheduleParts.svelte";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";

  afterDates(() => [listSchedules()]);

  const { coming, paused, ended } = $derived(await listSchedules());

  const isEmpty = $derived(coming.length + paused.length + ended.length === 0);
</script>

<PageTitle title="Schedules" />

<PageColumn>
  <Headline>
    {schedulesHeadline({ coming, paused, ended })}
  </Headline>

  {#if isEmpty}
    <EmptyScreen
      >Ask an agent for work to do later, such as “tomorrow at 9, remind me to call the hotel” or
      “every weekday at 7, check my trip”. What came back shows here.</EmptyScreen
    >
  {/if}

  <ScheduleParts {coming} {paused} {ended} />
</PageColumn>
