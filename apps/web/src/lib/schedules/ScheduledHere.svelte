<script lang="ts">
  import type { ChangedView } from "#lib/schedules/schedules.remote.ts";
  import { listChanged } from "#lib/schedules/schedules.remote.ts";
  import ScheduledRow from "#lib/schedules/ScheduledRow.svelte";
  import Rows from "#lib/page/Rows.svelte";

  /** The turn they were changed in. */
  let { turnId }: { turnId: string } = $props();

  const changed = $derived((await listChanged()).filter((one) => one.turnId === turnId));

  // Those you undid here, as they are since. Each keeps its place, and says so, until you leave the page.
  let undone = $state.raw<ReadonlyArray<ChangedView>>([]);

  const rows = $derived([
    ...undone,
    ...changed.filter(({ id }) => undone.every((one) => one.id !== id)),
  ]);
</script>

<!-- Where it happened, so what an agent will do on its own shows as it is kept, and takes one press to undo. -->
{#if rows.length > 0}
  <Rows label="Schedules changed here">
    {#each rows as schedule (schedule.id)}
      <ScheduledRow
        {schedule}
        isUndone={undone.includes(schedule)}
        onundo={(since) => (undone = [...undone, { ...schedule, ...since }])}
      />
    {/each}
  </Rows>
{/if}
