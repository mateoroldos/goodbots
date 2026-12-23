<script lang="ts">
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import RecentThreads from "#lib/threads/RecentThreads.svelte";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  let headline = $state<HTMLElement>();
</script>

<PageColumn>
  <div class="grid grid-cols-1 gap-8 max-sm:gap-6">
    <Headline bind:ref={headline}>What should we work on?</Headline>
    <NewThreadBox />
  </div>

  <WaitingOnYou {headline} />
  <RecentThreads />
</PageColumn>
