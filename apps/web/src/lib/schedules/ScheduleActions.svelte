<script lang="ts">
  import { action } from "#lib/action.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import type { ScheduleView } from "#lib/schedules/schedules.remote.ts";
  import {
    endSchedule,
    pauseSchedule,
    resumeSchedule,
    runScheduleNow,
  } from "#lib/schedules/schedules.remote.ts";

  interface Props {
    schedule: ScheduleView;
    /** Reads the page again, so a button is done once what it did shows. */
    onchanged: () => Promise<void>;
  }

  let { schedule, onchanged }: Props = $props();

  const isLive = $derived(schedule.nextAt !== undefined);
  const hasEnded = $derived(schedule.endedAt !== undefined);

  const running = action(async () => {
    await runScheduleNow(schedule.id);
    await onchanged();
  });

  const pausing = action(async () => {
    await (isLive ? pauseSchedule : resumeSchedule)(schedule.id);
    await onchanged();
  });

  const ending = action(async () => {
    await (hasEnded ? resumeSchedule : endSchedule)(schedule.id);
    await onchanged();
  });

  const failure = $derived(running.failure ?? pausing.failure ?? ending.failure);
</script>

<div class="grid gap-2">
  <div class="flex flex-wrap gap-2">
    {#if !hasEnded}
      <WorkButton
        variant="outline"
        class="max-sm:h-11"
        isWorking={running.isWorking}
        onclick={running.run}>Run now</WorkButton
      >
      {#if isLive || schedule.canResume}
        <WorkButton
          variant="outline"
          class="max-sm:h-11"
          isWorking={pausing.isWorking}
          onclick={pausing.run}>{isLive ? "Pause" : "Resume"}</WorkButton
        >
      {/if}
    {/if}
    {#if !hasEnded || schedule.canResume}
      <!-- One button for both, so the keyboard stays on it. -->
      <WorkButton
        variant="outline"
        class="max-sm:h-11"
        isWorking={ending.isWorking}
        onclick={ending.run}>{hasEnded ? "Bring back" : "End"}</WorkButton
      >
    {/if}
  </div>
  {#if failure !== undefined}
    <p role="alert" class="text-sm text-destructive">{failure}</p>
  {/if}
</div>
