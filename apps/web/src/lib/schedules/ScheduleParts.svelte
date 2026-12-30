<script lang="ts">
  import PageSection from "#lib/page/PageSection.svelte";
  import ScheduleRow from "#lib/schedules/ScheduleRow.svelte";
  import type { ListedSchedules } from "#lib/schedules/schedules.remote.ts";

  let { coming, paused, ended }: ListedSchedules = $props();

  const parts = $derived([
    { title: "Coming up", schedules: coming },
    { title: "Paused", schedules: paused },
    { title: "Ended", schedules: ended },
  ]);
</script>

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
