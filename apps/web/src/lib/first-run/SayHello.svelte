<script lang="ts">
  import { Predicate } from "effect";
  import { resolve } from "$app/paths";
  import type { ListedAgent } from "#lib/agents/agents.remote.ts";
  import FirstStarts from "#lib/first-run/FirstStarts.svelte";
  import ModelAnswer from "#lib/models/ModelAnswer.svelte";
  import { installModel } from "#lib/models/models.remote.ts";
  import Headline from "#lib/page/Headline.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  interface Props {
    agent: ListedAgent;
    /** What answers, as far as goodbots knows. */
    model: string | undefined;
  }

  let { agent, model }: Props = $props();

  const { check } = $derived(await installModel());
</script>

<Headline>Say hello to {agent.name}.</Headline>

<div class="grid grid-cols-1 gap-3">
  <NewThreadBox agentId={agent.id} />
  {#if model === undefined}
    <p class="text-sm text-muted-foreground">
      {agent.name} can’t answer yet.
      <a href={resolve("/")} class="text-foreground underline underline-offset-4">Connect a model</a
      >
    </p>
  {:else if !agent.hasOwnModel && Predicate.isTagged(check, "Answered")}
    <ModelAnswer {...check} />
  {/if}
</div>

<FirstStarts />
