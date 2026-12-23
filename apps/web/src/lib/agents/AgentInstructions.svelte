<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { agentInstructions } from "#lib/agents/agents.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";

  let { agentId }: { agentId: string } = $props();

  const instructions = $derived((await agentInstructions(agentId)) ?? "");
  const paragraphs = $derived(instructions.split(/\n\s*\n/));
  const words = $derived(instructions.split(/\s+/).filter((word) => word !== "").length);

  /** The most it shows before you ask for the rest, in pixels. */
  const most = 192;

  let height = $state(0);
  let isWhole = $state(false);

  const isLong = $derived(height > most);
</script>

<section aria-labelledby="instructions" class="grid grid-cols-1 gap-2.5">
  <h2 id="instructions" class="text-xs font-medium text-muted-foreground">Instructions</h2>
  {#if words === 0}
    <p class="text-sm text-muted-foreground">Its file says nothing yet.</p>
  {:else}
    <div
      id="instructions-text"
      style:max-height={isWhole ? undefined : `${most}px`}
      class={[
        "overflow-hidden",
        isLong && !isWhole && "mask-linear-[to_bottom,black_60%,transparent]",
      ]}
    >
      <div
        bind:clientHeight={height}
        class="grid gap-3 font-serif text-lg leading-snug wrap-anywhere whitespace-pre-wrap"
      >
        {#each paragraphs as paragraph, index (index)}
          <p><AgentText text={paragraph} /></p>
        {/each}
      </div>
    </div>
    {#if isLong}
      <Button
        variant="outline"
        class="justify-self-start max-sm:h-11"
        aria-expanded={isWhole}
        aria-controls="instructions-text"
        onclick={() => (isWhole = !isWhole)}
        >{isWhole ? "Read less" : `Read all, ${words.toLocaleString()} words`}</Button
      >
    {/if}
  {/if}
</section>
