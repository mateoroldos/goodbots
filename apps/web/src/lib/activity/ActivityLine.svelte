<script lang="ts">
  import { resolve } from "$app/paths";
  import type { ActivityLine } from "#lib/activity/activity.remote.ts";
  import CallLine from "#lib/tools/CallLine.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  let { line }: { line: ActivityLine } = $props();

  const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
</script>

<li class="grid gap-x-4 gap-y-0.5 py-2.5 sm:flex sm:items-baseline">
  <div class="min-w-0 flex-1 text-muted-foreground">
    <p class="text-pretty wrap-anywhere">
      <span class="font-medium text-foreground"><AgentText text={line.who} /></span>
      <AgentText text={line.about ? `${line.did} ` : line.did} />{#if line.about}<a
          href={resolve("/threads/[threadId]", { threadId: line.about.id })}
          class="text-foreground underline decoration-border underline-offset-4 hover:decoration-current"
          ><AgentText text={line.about.title} /></a
        >{/if}{#if line.call}: <CallLine call={line.call} />{/if}
    </p>
    {#if line.why}
      <p class="text-xs text-pretty wrap-anywhere"><AgentText text={line.why} /></p>
    {/if}
  </div>
  <div class="flex flex-wrap items-baseline gap-x-4 text-xs text-muted-foreground">
    {#if line.needsYou}
      <a
        href={resolve("/needs-you")}
        class="shrink-0 font-medium text-brand hover:underline max-sm:-mb-2.5 max-sm:py-3.5"
        >Needs you</a
      >
    {/if}
    {#if line.thread}
      <a
        href={resolve("/threads/[threadId]", { threadId: line.thread.id })}
        class="max-w-[min(10rem,100%)] truncate hover:underline max-sm:-mb-2.5 max-sm:py-3.5"
        ><AgentText text={line.thread.title} /></a
      >
    {/if}
    {#if line.project !== undefined}
      <a
        href={resolve("/projects/[projectId]", { projectId: line.project.id })}
        class="max-w-[min(10rem,100%)] truncate hover:underline max-sm:-mb-2.5 max-sm:py-3.5"
        ><AgentText text={line.project.title} /></a
      >
    {/if}
    <time datetime={line.at} class="shrink-0 tabular-nums sm:w-14 sm:text-right"
      >{hour.format(new Date(line.at))}</time
    >
  </div>
</li>
