<script lang="ts">
  import { resolve } from "$app/paths";
  import type { ActivityLine } from "#lib/activity/activity.remote.ts";
  import CallLine from "#lib/tools/CallLine.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  let { line }: { line: ActivityLine } = $props();

  const hour = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
</script>

<li class="grid gap-x-4 gap-y-0.5 py-2.5 sm:flex sm:items-baseline">
  <div class="min-w-0 flex-1 text-muted-foreground">
    <p class="text-pretty wrap-anywhere">
      <span class="font-medium text-foreground"><AgentText text={line.who} /></span>
      <AgentText text={line.did} />{#if line.call}: <CallLine call={line.call} />{/if}
    </p>
    {#if line.why}
      <p class="text-xs text-pretty wrap-anywhere"><AgentText text={line.why} /></p>
    {/if}
  </div>
  <div class="flex items-baseline gap-4 text-xs text-muted-foreground">
    {#if line.needsYou}
      <a href={resolve("/needs-you")} class="shrink-0 font-medium text-brand hover:underline"
        >Needs you</a
      >
    {/if}
    {#if line.thread}
      <a
        href={resolve("/threads/[threadId]", { threadId: line.thread.id })}
        class="max-w-40 truncate hover:underline max-sm:py-1.5"
        ><AgentText text={line.thread.title} /></a
      >
    {/if}
    {#if line.project !== undefined}
      <span class="max-w-40 truncate"><AgentText text={line.project} /></span>
    {/if}
    <time datetime={line.at} class="shrink-0 tabular-nums sm:w-14 sm:text-right"
      >{hour.format(new Date(line.at))}</time
    >
  </div>
</li>
