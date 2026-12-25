<script lang="ts">
  import CommandLine from "#lib/models/CommandLine.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import type { ShownProblem } from "#lib/tools/shown-problem.ts";

  interface Props {
    problem: ShownProblem;
    /** Whether it says what it is about, where that isn't said already. */
    isNamed: boolean;
  }

  let { problem, isNamed }: Props = $props();

  const { about, why, fix, save } = $derived(problem);
</script>

<!-- What is wrong with a tool or a connection, and what you can do. A key's command stands alone, to copy. -->
{#if isNamed}<span class="font-mono text-foreground">{about}</span>{/if}
{#if save}
  <ProblemText {why} fix={save.first} />
  <div class="my-1.5"><CommandLine command={save.command} /></div>
  Then press Enter and Ctrl D.
{:else}
  <ProblemText {why} {fix} />
{/if}
