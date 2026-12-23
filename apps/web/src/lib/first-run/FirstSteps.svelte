<script lang="ts">
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import type { ListedAgent } from "#lib/agents/agents.remote.ts";
  import type { FirstStep as Step } from "#lib/first-run/first-step.ts";
  import FirstStep from "#lib/first-run/FirstStep.svelte";

  interface Props {
    step: Step["step"];
    /** The agent you made. */
    agent?: ListedAgent;
    /** What answers, once something can. */
    model?: string | undefined;
  }

  let { step, agent, model }: Props = $props();
</script>

{#snippet face()}
  {#if agent}<AgentFace {agent} class="size-5.5" />{/if}
{/snippet}

<!-- Where you are, and what you made on the way. -->
<ol aria-label="First steps" class="flex items-center gap-5 text-sm max-sm:gap-3.5">
  <FirstStep
    number={1}
    title={agent?.name ?? "Your agent"}
    state={step === "agent" ? "open" : "done"}
    mark={face}
  />
  <FirstStep
    number={2}
    title={step === "hello" ? (model ?? "No model yet") : "Its model"}
    state={step === "model" ? "open" : step === "hello" && model !== undefined ? "done" : "later"}
  />
  <FirstStep number={3} title="Say hello" state={step === "hello" ? "open" : "later"} />
</ol>
