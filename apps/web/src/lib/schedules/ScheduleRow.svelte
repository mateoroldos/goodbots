<script lang="ts">
  import { resolve } from "$app/paths";
  import { agentShown } from "#lib/agents/agent-name.ts";
  import AgentName from "#lib/agents/AgentName.svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import OutcomeWord from "#lib/schedules/OutcomeWord.svelte";
  import { dateWords, rhythmHere, starting } from "#lib/schedules/schedule-words.ts";
  import type { ListedSchedule } from "#lib/schedules/schedules.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";

  interface Props {
    schedule: ListedSchedule;
    /** It stands on its project's page, so it doesn't name it. */
    inProject: boolean;
    /** Its part of the page is called Next, so its date stands alone. */
    isNext?: boolean;
  }

  let { schedule, inProject, isNext = false }: Props = $props();

  const { agents } = $derived(await listAgents());

  const when = $derived.by(() => {
    if (schedule.nextAt === undefined) {
      return rhythmHere(schedule);
    }

    const date = dateWords(schedule.nextAt, clock.now);

    return isNext ? starting(date) : `Next: ${date}`;
  });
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
      <span class="ml-1.5 text-muted-foreground"
        ><AgentName agent={agentShown(agents, schedule.agent.id)} />
        {#if schedule.project && !inProject}in <AgentText
            text={schedule.project.title}
          />{/if}</span
      >
    </span>
    <span class="flex items-baseline gap-4 text-xs">
      {#if schedule.last}<OutcomeWord outcome={schedule.last} />{/if}
      <span
        class="text-muted-foreground tabular-nums sm:min-w-36 sm:text-right sm:whitespace-nowrap"
      >
        {when}
      </span>
    </span>
  </a>
</li>
