<script lang="ts">
  import ApprovalList from "#lib/approvals/ApprovalList.svelte";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { needsYou } from "#lib/approvals/needs-you.ts";

  interface Props {
    /** Only what waits in this project. */
    projectId?: string;
    /** The page's own headline, which takes the focus once nothing is left here. */
    headline: HTMLElement | undefined;
  }

  let { projectId, headline }: Props = $props();

  // Kept current by the layout: an agent's request appears here as it asks, and leaves once you decide it, from any tab.
  const all = $derived(await waitingOnYou());

  const waiting = $derived(
    projectId === undefined ? all : all.filter(({ project }) => project?.id === projectId),
  );

  let title = $state<HTMLElement>();
</script>

<!-- Without a row it takes no room. Not `empty:hidden`: the sheet's place in the list leaves a space here. -->
<section aria-labelledby="needs-you" class="hidden has-[ul]:block">
  <ApprovalList
    {waiting}
    most={3}
    inProject={projectId !== undefined}
    labelledby="needs-you"
    onleave={(isLast) => (isLast ? headline : title)?.focus()}
  >
    {#snippet heading()}
      <h2
        bind:this={title}
        id="needs-you"
        tabindex="-1"
        class="mx-3 mt-1 mb-0.5 justify-self-start rounded-sm text-xs font-medium text-brand outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {waiting.length === 0 ? "Nothing else needs you" : needsYou(waiting.length)}
      </h2>
    {/snippet}
  </ApprovalList>
</section>
