<script lang="ts">
  import WarningIcon from "phosphor-svelte/lib/WarningIcon";
  import type { Snippet } from "svelte";
  import { listAgents } from "#lib/agents/agents.remote.ts";

  interface Props {
    /** The agent the page is about, for its file alone. Without one, every broken file shows. */
    agentId?: string;
    /** What to say when no file is there for that agent, broken or not. */
    children?: Snippet;
  }

  let { agentId, children }: Props = $props();

  const { agents, broken } = $derived(await listAgents());

  // A linked `agents` folder hides every agent's file.
  const shown = $derived(
    broken.filter(
      ({ file }) => agentId === undefined || file === `agents/${agentId}.md` || file === "agents",
    ),
  );
</script>

<!--
  Which agents' files goodbots can't read, and why. Each goes once you fix it. The box is there while nothing is broken,
  taking no room, since a screen reader hears only what changes in a box it knows.
-->
<div role="status" class={["grid gap-2 text-sm", shown.length === 0 && "sr-only"]}>
  {#each shown as { file, why } (file)}
    <p class="flex gap-2">
      <WarningIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-destructive" />
      <span class="min-w-0 wrap-anywhere">
        goodbots can't read <span class="font-mono text-xs">{file}</span>, so no agent runs from it:
        {why}.
      </span>
    </p>
  {/each}
</div>

{#if shown.length === 0 && !agents.some(({ id }) => id === agentId)}
  {@render children?.()}
{/if}
