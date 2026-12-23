<script lang="ts">
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import type { ListedAgent } from "#lib/agents/agents.remote.ts";
  import ConnectModel from "#lib/models/ConnectModel.svelte";
  import { checkModel } from "#lib/models/models.remote.ts";
  import Headline from "#lib/page/Headline.svelte";

  let { agent }: { agent: ListedAgent } = $props();
</script>

<div class="grid grid-cols-1 gap-3">
  <div class="flex items-center gap-4">
    <AgentFace {agent} class="size-16 rounded-xl" letter="text-3xl" />
    <div class="min-w-0"><Headline>{agent.name} needs a model to think with.</Headline></div>
  </div>
  <p class="text-sm text-muted-foreground">
    A model comes from a company you choose. Connect one, and {agent.name} can answer.
  </p>
</div>

<ConnectModel form={checkModel}>
  {#snippet beside()}
    <Button
      href="{resolve('/')}?model=later"
      variant="ghost"
      class="text-muted-foreground max-sm:h-11 sm:ml-auto">Go on without a model</Button
    >
  {/snippet}
</ConnectModel>
