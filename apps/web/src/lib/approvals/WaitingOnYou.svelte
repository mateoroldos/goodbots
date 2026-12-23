<script lang="ts">
  import ApprovalList from "#lib/approvals/ApprovalList.svelte";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { needsYou } from "#lib/approvals/needs-you.ts";
  import { isWritingFirst } from "#lib/threads/drafts.svelte.ts";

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

<section aria-labelledby="needs-you" class="grid grid-cols-1 gap-1 empty:hidden">
  <!-- While you write, the page's one filled button is Send. -->
  <ApprovalList
    {waiting}
    isWriting={isWritingFirst()}
    inProject={projectId !== undefined}
    labelledby="needs-you"
    onleave={(isLast) => (isLast ? headline : title)?.focus()}
  >
    {#snippet heading()}
      <h2
        bind:this={title}
        id="needs-you"
        tabindex="-1"
        class="justify-self-start rounded-sm text-xs font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {waiting.length === 0 ? "Nothing else needs you" : needsYou(waiting.length)}
      </h2>
    {/snippet}
  </ApprovalList>
</section>
