<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import { attempt } from "#lib/attempt.ts";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { tryConnection } from "#lib/tools/tools.remote.ts";

  interface Props {
    /** The connection's name. */
    connectionId: string;
    /** Whether goodbots is trying it now. */
    isTrying: boolean;
    /** Runs when you ask, for this to stay while goodbots tries. */
    onTry: () => void;
    /** Runs when this goes from the page and takes the focus with it, as it does once the connection works. */
    onGone: () => void;
  }

  let { connectionId, isTrying, onTry, onGone }: Props = $props();

  let isAsking = $state(false);
  let hasAsked = false;
  let failure = $state<string>();

  const isBusy = $derived(isAsking || isTrying);

  /** `disabled` would drop the focus one that fails needs to try again. */
  async function start() {
    if (isBusy) {
      return;
    }

    isAsking = true;
    hasAsked = true;
    onTry();
    failure = await attempt(() => tryConnection(connectionId), "Try again");
    isAsking = false;
  }

  onDestroy(async () => {
    await tick();

    if (hasAsked && document.activeElement === document.body) {
      onGone();
    }
  });
</script>

{#if failure !== undefined}
  <span role="alert" class="text-xs text-destructive">
    <ProblemText why={failure} fix={undefined} />
  </span>
{/if}
<Button
  variant="outline"
  size="sm"
  class="aria-disabled:opacity-50 max-sm:h-11"
  aria-label="{isBusy ? 'Trying' : 'Try'} {connectionId}{isBusy ? '' : ' again'}"
  aria-disabled={isBusy}
  onclick={start}>{isBusy ? "Trying…" : "Try again"}</Button
>
