<script lang="ts">
  import type { Face } from "@goodbots/domain/face";
  import AgentFace from "#lib/agents/AgentFace.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  /** One of your agents. Never an outside one, which could take the name of one of yours. */
  let { agent }: { agent: { readonly name: string; readonly face?: Face | undefined } } = $props();
</script>

<!-- An agent where its name says who. In a sentence, the name alone. It runs in a line of text, which can cut it. -->
<AgentFace {agent} class="mr-1.5 inline-grid align-text-bottom" /><AgentText text={agent.name} />
