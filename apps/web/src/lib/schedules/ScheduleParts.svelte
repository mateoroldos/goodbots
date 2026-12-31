<script lang="ts">
  import PageSection from "#lib/page/PageSection.svelte";
  import ScheduleRow from "#lib/schedules/ScheduleRow.svelte";
  import type { ListedSchedules } from "#lib/schedules/schedules.remote.ts";
  import Rows from "#lib/page/Rows.svelte";

  interface Props extends ListedSchedules {
    /** They stand on their project's page, so none names it. */
    inProject?: boolean;
  }

  let { coming, paused, ended, inProject = false }: Props = $props();

  const parts = $derived([
    { title: "Coming up", schedules: coming },
    { title: "Paused", schedules: paused },
    { title: "Ended", schedules: ended },
  ]);
</script>

{#each parts as { title, schedules } (title)}
  {#if schedules.length > 0}
    <PageSection {title}>
      <Rows>
        {#each schedules as schedule (schedule.id)}
          <ScheduleRow {schedule} {inProject} />
        {/each}
      </Rows>
    </PageSection>
  {/if}
{/each}
