<script lang="ts">
  import { afterDates } from "#lib/activity/after-activity.svelte.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageSection from "#lib/page/PageSection.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import ScheduleRow from "#lib/schedules/ScheduleRow.svelte";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";
  import { yourTimezone } from "#lib/time/timezone.remote.ts";
  import YourTimezone from "#lib/time/YourTimezone.svelte";

  afterDates(() => [listSchedules(), yourTimezone()]);

  const { coming, paused, ended } = $derived(await listSchedules());

  const needing = $derived(
    [...coming, ...paused, ...ended].filter(({ last }) => last?.kind === "you").length,
  );

  const parts = $derived([
    { title: "Coming up", schedules: coming },
    { title: "Paused", schedules: paused },
    { title: "Ended", schedules: ended },
  ]);

  const isEmpty = $derived(parts.every(({ schedules }) => schedules.length === 0));
</script>

<PageTitle title="Schedules" />

{#snippet headline()}
  <Headline>
    {#if needing > 0}
      {needing === 1 ? "One schedule needs you" : `${needing} schedules need you`}
    {:else if coming.length === 0}
      Nothing is coming up
    {:else}
      {coming.length === 1
        ? "One schedule is coming up"
        : `${coming.length} schedules are coming up`}
    {/if}
  </Headline>
{/snippet}

<PageColumn>
  {#if isEmpty}
    {@render headline()}
    <EmptyScreen
      >Ask an agent for work to do later, such as “tomorrow at 9, remind me to call the hotel” or
      “every weekday at 7, check my trip”. What came back shows here.</EmptyScreen
    >
    <YourTimezone kept={0} />
  {:else}
    <header class="grid gap-3">
      {@render headline()}
      <YourTimezone kept={coming.length + paused.length} />
    </header>
  {/if}

  {#each parts as { title, schedules } (title)}
    {#if schedules.length > 0}
      <PageSection {title}>
        <ul class="divide-y text-sm">
          {#each schedules as schedule (schedule.id)}
            <ScheduleRow {schedule} />
          {/each}
        </ul>
      </PageSection>
    {/if}
  {/each}
</PageColumn>
