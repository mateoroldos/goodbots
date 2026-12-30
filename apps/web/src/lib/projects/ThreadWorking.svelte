<script lang="ts">
  import { resolve } from "$app/paths";
  import StopIcon from "phosphor-svelte/lib/StopIcon";
  import { action } from "#lib/action.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import type { projectWork } from "#lib/projects/projects.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { stopThread } from "#lib/threads/threads.remote.ts";
  import Elapsed from "#lib/time/Elapsed.svelte";

  interface Props {
    work: Awaited<ReturnType<typeof projectWork>>["working"][number];
    /** What it does now, when a tool runs. */
    doing: string | undefined;
    /** Runs once you stopped it, as Stop goes with the line. */
    onstopped: () => void;
  }

  let { work, doing, onstopped }: Props = $props();

  const stopping = action(async () => {
    await stopThread(work.threadId);
    onstopped();
  }, "Stop it again");
</script>

<li class="grid gap-1">
  <div class="flex items-center gap-2.5 max-sm:items-start">
    <span aria-hidden="true" class="size-1.5 shrink-0 rounded-full bg-success max-sm:mt-1.75"
    ></span>
    <p class="min-w-0 wrap-anywhere max-sm:flex-1">
      <span role="status" class="font-medium text-success"
        ><AgentText text={work.agent} /> is working in
        <a
          href={resolve("/threads/[threadId]", { threadId: work.threadId })}
          class="rounded-sm underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          ><AgentText text={work.title} /></a
        ></span
      >
      {#if doing !== undefined}<span class="text-muted-foreground">{doing}</span>{/if}
      <Elapsed since={work.since} />
    </p>
    <WorkButton
      variant="outline"
      size="sm"
      class="shrink-0 text-sm max-sm:h-11"
      aria-label="Stop {work.agent} in {work.title}"
      isWorking={stopping.isWorking}
      onclick={stopping.run}><StopIcon weight="fill" aria-hidden="true" />Stop</WorkButton
    >
  </div>
  {#if stopping.failure !== undefined}
    <p role="alert" class="pl-4 text-destructive">{stopping.failure}</p>
  {/if}
</li>
