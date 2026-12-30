<script lang="ts">
  import { page } from "$app/state";
  import { afterDates } from "#lib/activity/after-activity.svelte.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { getProject } from "#lib/projects/projects.remote.ts";
  import { schedulesHeadline } from "#lib/schedules/schedule-words.ts";
  import ScheduleParts from "#lib/schedules/ScheduleParts.svelte";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";

  // Before the read below, so a change while it loads reads it again.
  afterDates(() => [listSchedules()]);

  const project = $derived(await getProject(page.params.projectId ?? ""));
  const all = $derived(await listSchedules());

  const ofProject = <Schedule extends { readonly project: { readonly id: string } | undefined }>(
    schedules: ReadonlyArray<Schedule>,
  ) => schedules.filter((schedule) => schedule.project?.id === project.id);

  const coming = $derived(ofProject(all.coming));
  const paused = $derived(ofProject(all.paused));
  const ended = $derived(ofProject(all.ended));

  const isEmpty = $derived(coming.length + paused.length + ended.length === 0);
</script>

<PageTitle title="Schedules, {project.title}" />

<PageColumn isWide>
  <Headline>{schedulesHeadline({ coming, paused, ended })}</Headline>

  {#if isEmpty}
    <EmptyScreen isAlone={false}
      >Ask for work to do later, such as “every weekday at 7, check my trip”. Each schedule made in
      a thread of this project shows here.</EmptyScreen
    >
  {/if}

  <ScheduleParts {coming} {paused} {ended} inProject />
</PageColumn>
