<script lang="ts">
  import { resolve } from "$app/paths";
  import { action } from "#lib/action.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import { dateWords, rhythmHere } from "#lib/schedules/schedule-words.ts";
  import type { ChangedView, ScheduleView } from "#lib/schedules/schedules.remote.ts";
  import { undoSchedule } from "#lib/schedules/schedules.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";

  interface Props {
    schedule: ChangedView;
    /** You undid it here. */
    isUndone: boolean;
    /** Runs once it is undone, with the schedule as it is since, for the list to keep its row. */
    onundo: (since: ScheduleView) => void;
  }

  let { schedule, isUndone, onundo }: Props = $props();

  const did = { added: "Scheduled", changed: "Schedule changed", ended: "Schedule ended" };

  // One that ran at its only date still says when that was.
  const hasStopped = $derived(
    schedule.endedAt !== undefined && (isUndone || schedule.change === "ended"),
  );

  const coming = $derived.by(() => {
    if (schedule.nextAt !== undefined) {
      return `Next: ${dateWords(schedule.nextAt, clock.now)}`;
    }

    return schedule.endedAt === undefined ? "Paused" : "";
  });

  let row = $state<HTMLLIElement>();

  const undoing = action(async () => {
    onundo(await undoSchedule({ scheduleId: schedule.id, turnId: schedule.turnId }));
    // The button goes with what it did.
    row?.focus();
  });
</script>

<li
  bind:this={row}
  tabindex="-1"
  class="flex flex-wrap items-baseline gap-x-3 rounded-sm py-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
>
  <div class="min-w-0 flex-1 wrap-anywhere">
    <p class="text-xs text-muted-foreground" role="status">
      {isUndone ? "Undone" : did[schedule.change]}
    </p>
    <p class="mt-0.5">
      <a
        href={resolve("/schedules/[scheduleId]", { scheduleId: schedule.id })}
        class="rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        ><AgentText text={schedule.title} /></a
      >{#if !hasStopped}<span class="text-muted-foreground">. {rhythmHere(schedule)}. {coming}</span
        >{/if}
    </p>
  </div>
  {#if !isUndone && schedule.canUndo}
    <WorkButton
      variant="ghost"
      size="sm"
      class="-mr-2.5 text-muted-foreground max-sm:h-11 max-sm:self-center"
      aria-label="Undo: {did[schedule.change]}, {schedule.title}"
      isWorking={undoing.isWorking}
      onclick={undoing.run}>Undo</WorkButton
    >
  {/if}
  {#if undoing.failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{undoing.failure}</p>
  {/if}
</li>
