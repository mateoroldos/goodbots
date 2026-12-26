<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { tryConnection } from "#lib/tools/tools.remote.ts";

  interface Props {
    /** The connection's name. */
    connectionId: string;
    /** Whether goodbots is trying it now. */
    isTrying: boolean;
    /** Runs when you ask, for this to stay while goodbots tries. */
    onTry: () => void;
    /** Runs when this goes from the page after you asked, as it does once the connection works, with whether the focus went too. */
    onGone: (hadFocus: boolean) => void;
  }

  let { connectionId, isTrying, onTry, onGone }: Props = $props();

  let isAsking = $state(false);
  let hasAsked = false;
  let failure = $state<string>();

  const isBusy = $derived(isAsking || isTrying);

  async function start() {
    isAsking = true;
    hasAsked = true;
    onTry();
    failure = await attempt(() => tryConnection(connectionId), "Try again");
    isAsking = false;
  }

  onDestroy(async () => {
    await tick();

    if (hasAsked) {
      onGone(document.activeElement === document.body);
    }
  });
</script>

{#if failure !== undefined}
  <span role="alert" class="text-xs text-destructive">
    <ProblemText why={failure} fix={undefined} />
  </span>
{/if}
<WorkButton
  variant="outline"
  size="sm"
  class="max-sm:h-11"
  aria-label="Try {connectionId} again"
  isWorking={isBusy}
  onclick={start}>Try again</WorkButton
>
