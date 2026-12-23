<script lang="ts">
  import ApprovalList from "#lib/approvals/ApprovalList.svelte";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { needsYou } from "#lib/approvals/needs-you.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  // Kept current by the layout.
  const waiting = $derived(await waitingOnYou());

  let headline = $state<HTMLElement>();
</script>

<PageTitle title="Needs you" />

<PageColumn>
  <hgroup class="grid gap-3">
    <Headline bind:ref={headline} id="headline">{needsYou(waiting.length)}</Headline>
    {#if waiting.length === 0}
      <p class="text-sm text-muted-foreground">
        When an agent wants to do something that leaves goodbots, it asks you here.
      </p>
    {/if}
  </hgroup>

  <ApprovalList {waiting} labelledby="headline" onleave={() => headline?.focus()} />
</PageColumn>
