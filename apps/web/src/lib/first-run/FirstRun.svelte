<script lang="ts">
  import { Predicate } from "effect";
  import { settled, untrack } from "svelte";
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import ConnectFirstModel from "#lib/first-run/ConnectFirstModel.svelte";
  import CreateFirstAgent from "#lib/first-run/CreateFirstAgent.svelte";
  import FirstSteps from "#lib/first-run/FirstSteps.svelte";
  import { firstStep } from "#lib/first-run/first-step.ts";
  import SayHello from "#lib/first-run/SayHello.svelte";
  import { installModel } from "#lib/models/models.remote.ts";

  // goodbots starts with a key in a new run, which counts as a change.
  afterActivity(() => [installModel()]);

  const agents = $derived(await listAgents());
  const model = $derived(await installModel());

  const isAnswering = $derived(model.isSetUp && !Predicate.isTagged(model.check, "Unanswered"));

  const first = $derived(
    firstStep({
      agent: agents[0],
      model: isAnswering ? model.name : undefined,
      isLater: page.url.searchParams.get("model") === "later",
    }),
  );

  let steps = $state<HTMLElement>();
  let shown = untrack(() => first.step);

  // The next step shows once it has what it reads.
  const focusHeadline = () => settled().then(() => steps?.querySelector("h1")?.focus());

  // A step that ends takes the button you pressed with it.
  $effect(() => {
    if (first.step !== shown) {
      shown = first.step;
      void focusHeadline();
    }
  });

  // Creating the agent comes back to this page, where Kit moves the focus to its top.
  afterNavigate(({ from, to }) => {
    if (from?.url.pathname === to?.url.pathname) {
      void focusHeadline();
    }
  });
</script>

<div bind:this={steps} class="grid grid-cols-1 gap-8 max-sm:gap-6">
  <FirstSteps {...first} />

  {#if first.step === "agent"}
    <CreateFirstAgent />
  {:else if first.step === "model"}
    <ConnectFirstModel agent={first.agent} />
  {:else}
    <SayHello agent={first.agent} model={first.model} />
  {/if}
</div>
