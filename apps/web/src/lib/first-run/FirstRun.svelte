<script lang="ts">
  import { settled, untrack } from "svelte";
  import { afterNavigate } from "$app/navigation";
  import { listAgents } from "#lib/agents/agents.remote.ts";
  import CreateFirstAgent from "#lib/first-run/CreateFirstAgent.svelte";
  import SayHello from "#lib/first-run/SayHello.svelte";

  const agent = $derived((await listAgents()).agents[0]);

  let step = $state<HTMLElement>();
  let isAgentThere = untrack(() => agent !== undefined);

  const focusHeadline = () => settled().then(() => step?.querySelector("h1")?.focus());

  // The form you made the agent with goes, and the focus with it.
  $effect(() => {
    if ((agent !== undefined) !== isAgentThere) {
      isAgentThere = agent !== undefined;
      void focusHeadline();
    }
  });

  // Creating it comes back to this page, where Kit moves the focus to its top.
  afterNavigate(({ from, to }) => {
    if (from?.url.pathname === to?.url.pathname) {
      void focusHeadline();
    }
  });
</script>

<div bind:this={step} class="grid grid-cols-1 gap-8 max-sm:gap-6">
  {#if agent}
    <SayHello {agent} />
  {:else}
    <CreateFirstAgent />
  {/if}
</div>
