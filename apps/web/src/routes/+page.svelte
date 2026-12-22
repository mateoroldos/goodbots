<script lang="ts">
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import RecentThreads from "#lib/threads/RecentThreads.svelte";
  import { startThread } from "#lib/threads/threads.remote.ts";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  let headline = $state<HTMLElement>();

  const isWriting = $derived((startThread.fields.text.value() ?? "").trim() !== "");
</script>

<!-- 700px of text, with the space beside it. -->
<div
  class="mx-auto grid max-w-191 grid-cols-1 gap-10 px-8 py-16 max-sm:gap-8 max-sm:px-5 max-sm:pt-3 max-sm:pb-6"
>
  <div class="grid grid-cols-1 gap-8 max-sm:gap-6">
    <h1
      bind:this={headline}
      tabindex="-1"
      class="justify-self-start rounded-sm font-serif text-3xl tracking-tight text-balance outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      What should we work on?
    </h1>
    <NewThreadBox />
  </div>

  <WaitingOnYou {isWriting} {headline} />
  <RecentThreads />
</div>
