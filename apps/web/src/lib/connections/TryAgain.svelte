<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import { tryConnection } from "#lib/tools/tools.remote.ts";
  import Failure from "#lib/page/Failure.svelte";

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
    failure = undefined;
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

<!-- On a line of its own, under the connection's name. -->
<Failure why={failure} class="order-last basis-full pl-7" />
<WorkButton
  variant="outline"
  size="sm"
  aria-label="Try {connectionId} again"
  isWorking={isBusy}
  onclick={start}>Try again</WorkButton
>
