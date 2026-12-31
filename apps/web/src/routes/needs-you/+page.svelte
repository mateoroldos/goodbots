<script lang="ts">
  import ApprovalList from "#lib/approvals/ApprovalList.svelte";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { needsYou } from "#lib/approvals/needs-you.ts";
  import ApproveFromPhone from "#lib/channels/ApproveFromPhone.svelte";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import Offline from "#lib/page/Offline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  // Kept current by the layout.
  const waiting = $derived(await waitingOnYou());

  let headline = $state<HTMLElement>();
</script>

<PageTitle title="Needs you" />
<PageBar title="Needs you" />

<PageColumn>
  <Headline bind:ref={headline} id="headline">{needsYou(waiting.length)}</Headline>

  <Offline />

  <ApprovalList {waiting} labelledby="headline" onleave={() => headline?.focus()}>
    {#snippet empty()}
      <EmptyScreen>When an agent needs your yes, it asks you here.</EmptyScreen>
    {/snippet}
  </ApprovalList>

  <ApproveFromPhone />
</PageColumn>
