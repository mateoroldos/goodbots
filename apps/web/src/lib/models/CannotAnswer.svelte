<script lang="ts">
  import { Predicate } from "effect";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import type { ListedAgent } from "#lib/agents/agents.remote.ts";
  import ConnectModel from "#lib/models/ConnectModel.svelte";
  import ModelAnswer from "#lib/models/ModelAnswer.svelte";
  import { checkModel, installModel } from "#lib/models/models.remote.ts";

  interface Props {
    /** Who you are writing to. */
    agent: ListedAgent;
    /** Runs once a model answered. */
    onanswered: () => void;
  }

  let { agent, onanswered }: Props = $props();

  // goodbots starts with a key in a new run, which counts as a change.
  afterActivity(() => [installModel()]);

  const model = $derived(await installModel());

  /** As far as goodbots knows: a key is there, and the last check of it didn't fail. */
  const canAnswer = $derived(
    agent.hasOwnModel || (model.isSetUp && !Predicate.isTagged(model.check, "Unanswered")),
  );

  /** Whether it was here that you checked. */
  let isChecked = $state(false);
</script>

<!-- Under a new message: that its agent has no model to answer with, and how to connect one. -->
{#if !canAnswer}
  <details class="text-sm">
    <summary
      class="w-fit cursor-pointer list-none rounded-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3 [&::-webkit-details-marker]:hidden"
      >{agent.name} can’t answer yet.
      <span class="text-foreground underline underline-offset-4">Connect a model</span></summary
    >
    <div class="pt-4">
      <ConnectModel
        form={checkModel}
        variant="outline"
        onanswered={() => {
          isChecked = true;
          onanswered();
        }}
      />
    </div>
  </details>
{/if}
<div role="status" class="empty:hidden">
  {#if canAnswer && isChecked && Predicate.isTagged(model.check, "Answered")}
    <ModelAnswer {...model.check} />
  {/if}
</div>
