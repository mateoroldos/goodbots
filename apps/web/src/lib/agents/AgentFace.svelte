<script lang="ts">
  import type { Face } from "@goodbots/domain/face";
  import { cn } from "@goodbots/ui/utils.js";
  import AgentInitial from "#lib/agents/AgentInitial.svelte";
  import FaceDrawing from "@goodbots/face/FaceDrawing.svelte";

  interface Props {
    /** The agent, or its id as the name once no file has it. */
    agent: { readonly name: string; readonly face?: Face | undefined };
    /** The size and corners of either: 16px unless given. */
    class?: string;
    /** The letter's size, for one larger than 16px. */
    letter?: string;
  }

  let { agent, class: className, letter }: Props = $props();
</script>

<!-- What an agent looks like: its face, or its initial without one. The name is always beside it. -->
{#if agent.face}
  <FaceDrawing face={agent.face} class={className} />
{:else}
  <AgentInitial name={agent.name} class={cn(className, letter)} />
{/if}
