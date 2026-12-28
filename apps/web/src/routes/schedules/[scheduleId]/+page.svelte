<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { afterDates } from "#lib/activity/after-activity.svelte.ts";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageSection from "#lib/page/PageSection.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { showMore } from "#lib/page/show-more.ts";
  import RunRow from "#lib/schedules/RunRow.svelte";
  import { dateWords, rhythmHere } from "#lib/schedules/schedule-words.ts";
  import ScheduleActions from "#lib/schedules/ScheduleActions.svelte";
  import { getSchedule } from "#lib/schedules/schedules.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";
  import { Button } from "@goodbots/ui/ui/button";

  const step = 20;

  const asked = $derived({
    scheduleId: page.params.scheduleId ?? "",
    count: page.state.shown ?? step,
  });

  // Before the read below, so a change while it loads reads it again.
  afterDates(() => [getSchedule(asked)]);

  const schedule = $derived(await getSchedule(asked));

  const isWaiting = $derived(schedule.runs.some(({ kind }) => kind === "you"));

  const link =
    "rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50";
</script>

<PageTitle title={schedule.title} />

<PageColumn>
  <div class="grid grid-cols-1 gap-5">
    <hgroup class="grid grid-cols-1 gap-1.5">
      <p class="text-sm wrap-anywhere text-muted-foreground">
        <a href={resolve("/schedules")} class={[link, "max-sm:inline-block max-sm:py-3"]}
          >Schedules</a
        >
        / <span class="font-medium text-foreground"><AgentText text={schedule.title} /></span>
      </p>
      <Headline>
        {#if isWaiting}
          A run needs you
        {:else if schedule.nextAt !== undefined}
          Next: {dateWords(schedule.nextAt, clock.now)}
        {:else if schedule.endedAt !== undefined}
          Ended {dateWords(schedule.endedAt, clock.now)}
        {:else}
          Paused
        {/if}
      </Headline>
      <p class="text-sm text-muted-foreground">
        <span>{rhythmHere(schedule)}.</span>
        {#if isWaiting && schedule.nextAt !== undefined}
          <span>Next: {dateWords(schedule.nextAt, clock.now)}.</span>
        {/if}
        {#if schedule.endedAt === undefined}
          <span
            >To change it, ask <a
              href={resolve("/agents/[agentId]", { agentId: schedule.agent.id })}
              class={[link, "underline"]}>{schedule.agent.name}</a
            >.</span
          >
        {/if}
      </p>
    </hgroup>

    {#if schedule.endedAt === undefined || schedule.canResume}
      <ScheduleActions {schedule} onchanged={() => getSchedule(asked).refresh()} />
    {/if}
  </div>

  <PageSection title="What it asks">
    <p class="font-serif text-lg leading-snug wrap-anywhere whitespace-pre-wrap">
      <AgentText text={schedule.ask} />
    </p>
    <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span
        >Asks <a href={resolve("/agents/[agentId]", { agentId: schedule.agent.id })} class={link}
          >{schedule.agent.name}</a
        >
        {#if schedule.project}in
          <a
            href={resolve("/projects/[projectId]", { projectId: schedule.project.id })}
            class={link}><AgentText text={schedule.project.title} /></a
          >{/if}</span
      >
      {#if schedule.outside}<OutsideBadge outside={schedule.outside} />{/if}
    </p>
  </PageSection>

  <PageSection title="What came back">
    {#if schedule.runs.length === 0}
      <p class="py-2 text-sm text-muted-foreground">Nothing yet. Each run shows here.</p>
    {:else}
      <ol class="divide-y text-sm">
        {#each schedule.runs as run (run.id)}
          <RunRow {run} />
        {/each}
      </ol>
    {/if}
    {#if schedule.hasMore}
      <Button
        variant="outline"
        class="mt-3 justify-self-start max-sm:h-11"
        onclick={() => showMore(asked.count + step)}>Show older</Button
      >
    {/if}
  </PageSection>
</PageColumn>
