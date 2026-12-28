<script lang="ts">
  import { resolve } from "$app/paths";
  import OutcomeWord from "#lib/schedules/OutcomeWord.svelte";
  import { dateWords, starting } from "#lib/schedules/schedule-words.ts";
  import type { RunView } from "#lib/schedules/schedules.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { clock } from "#lib/time/clock.ts";

  let { run }: { run: RunView } = $props();
</script>

{#snippet line()}
  <span class="w-40 shrink-0 text-muted-foreground tabular-nums"
    >{starting(dateWords(run.at, clock.now))}</span
  >
  <span class="w-24 shrink-0"><OutcomeWord outcome={run} /></span>
  <!-- What has no thread to open says it whole here. -->
  <span
    class={[
      "min-w-0 flex-1 max-sm:col-span-2",
      run.threadId && "truncate max-sm:whitespace-normal",
    ]}
    ><AgentText text={run.text} />{#if run.isYours}<span class="text-muted-foreground"
        >{run.text === "" ? "" : " "}Run by you</span
      >{/if}</span
  >
{/snippet}

<li>
  {#if run.threadId}
    <a
      href={resolve("/threads/[threadId]", { threadId: run.threadId })}
      class="flex items-baseline gap-x-4 gap-y-0.5 rounded-sm py-2.5 underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:grid max-sm:grid-cols-[1fr_auto]"
      >{@render line()}</a
    >
  {:else}
    <div
      class="flex items-baseline gap-x-4 gap-y-0.5 py-2.5 max-sm:grid max-sm:grid-cols-[1fr_auto]"
    >
      {@render line()}
    </div>
  {/if}
</li>
