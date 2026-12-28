<script lang="ts">
  import { resolve } from "$app/paths";
  import OutcomeWord from "#lib/schedules/OutcomeWord.svelte";
  import { dateWords, rhythmHere } from "#lib/schedules/schedule-words.ts";
  import type { RunView, ScheduleView } from "#lib/schedules/schedules.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";

  let { schedule }: { schedule: ScheduleView & { readonly last: RunView | undefined } } = $props();
</script>

<li>
  <a
    href={resolve("/schedules/[scheduleId]", { scheduleId: schedule.id })}
    class="group flex items-baseline gap-x-4 gap-y-0.5 rounded-sm py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:grid"
  >
    <span class="min-w-0 flex-1 truncate">
      <span class="font-medium underline-offset-4 group-hover:underline"
        ><AgentText text={schedule.title} /></span
      >
      <span class="ml-1 text-muted-foreground"
        >{schedule.agent.name}
        {#if schedule.project}in <AgentText text={schedule.project.title} />{/if}</span
      >
    </span>
    <span class="flex items-baseline gap-4 text-xs">
      {#if schedule.last}<OutcomeWord outcome={schedule.last} />{/if}
      <span
        class="text-muted-foreground tabular-nums sm:min-w-36 sm:text-right sm:whitespace-nowrap"
      >
        {schedule.nextAt === undefined
          ? rhythmHere(schedule)
          : `Next: ${dateWords(schedule.nextAt, clock.now)}`}
      </span>
    </span>
  </a>
</li>
