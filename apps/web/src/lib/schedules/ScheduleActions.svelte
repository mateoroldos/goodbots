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
  import Failure from "#lib/page/Failure.svelte";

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

  const all = [running, pausing, ending];
  const failure = $derived(all.map(({ failure }) => failure).find((why) => why !== undefined));

  /** Only what the last press came to shows. */
  const press = ({ run }: (typeof all)[number]) => {
    for (const one of all) {
      one.clear();
    }

    return run();
  };
</script>

<div class="grid gap-2">
  <div class="flex flex-wrap gap-2">
    {#if !hasEnded}
      <WorkButton variant="outline" isWorking={running.isWorking} onclick={() => press(running)}
        >Run now</WorkButton
      >
      {#if isLive || schedule.canResume}
        <WorkButton variant="outline" isWorking={pausing.isWorking} onclick={() => press(pausing)}
          >{isLive ? "Pause" : "Resume"}</WorkButton
        >
      {/if}
    {/if}
    {#if !hasEnded || schedule.canResume}
      <!-- One button for both, so the keyboard stays on it. -->
      <WorkButton variant="outline" isWorking={ending.isWorking} onclick={() => press(ending)}
        >{hasEnded ? "Bring back" : "End"}</WorkButton
      >
    {/if}
  </div>
  <Failure why={failure} />
</div>
