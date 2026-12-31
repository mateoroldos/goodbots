<script lang="ts">
  import { resolve } from "$app/paths";
  import { afterDates } from "#lib/activity/after-activity.svelte.ts";
  import BoardCard from "#lib/projects/BoardCard.svelte";
  import ScheduleRow from "#lib/schedules/ScheduleRow.svelte";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";
  import Rows from "#lib/page/Rows.svelte";

  let { projectId }: { projectId: string } = $props();

  /** How many it shows before it sends you to their tab. */
  const most = 5;

  // Before the read below, so a change while it loads reads it again.
  afterDates(() => [listSchedules()]);

  // The next to run first.
  const coming = $derived(
    (await listSchedules()).coming.filter(({ project }) => project?.id === projectId),
  );
</script>

{#if coming.length > 0}
  <BoardCard title="Next">
    <Rows>
      {#each coming.slice(0, most) as schedule (schedule.id)}
        <ScheduleRow {schedule} inProject isNext />
      {/each}
    </Rows>
    {#if coming.length > most}
      <a
        href={resolve("/projects/[projectId]/schedules", { projectId })}
        class="mt-1 justify-self-start rounded-sm py-1.5 text-sm font-medium text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
        >All {coming.length} schedules</a
      >
    {/if}
  </BoardCard>
{/if}
