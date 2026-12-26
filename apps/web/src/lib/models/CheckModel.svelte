<script lang="ts">
  import { Predicate } from "effect";
  import { attempt } from "#lib/attempt.ts";
  import type { checkModel } from "#lib/models/models.remote.ts";
  import { installModel } from "#lib/models/models.remote.ts";
  import { followInstall } from "#lib/threads/threads.remote.ts";
  import Elapsed from "#lib/time/Elapsed.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    form: ReturnType<typeof checkModel.for>;
    /** The page's main button, unless something else is by now. */
    variant?: "default" | "outline";
    /** Runs once a model answered. */
    onanswered?: () => void;
  }

  let { form, variant = "default", onanswered }: Props = $props();

  const last = $derived((await installModel()).check);
  const isChecking = $derived(form.pending > 0);

  let since = $state("");
  let failure = $state<string>();

  // A page that only opens has no connection yet, which isn't goodbots stopping.
  let wasConnected = false;

  const isStopped = $derived.by(() => {
    const { connected } = followInstall();
    wasConnected ||= connected;

    return wasConnected && !connected;
  });
</script>

<div class="grid grid-cols-1 gap-3">
  <div role="alert" class="empty:hidden">
    {#if !isChecking && !isStopped}
      {#if failure !== undefined}
        <p class="text-destructive">{failure}</p>
      {:else if Predicate.isTagged(last, "Unanswered")}
        <p class="font-medium text-destructive wrap-anywhere">{last.what}</p>
        <p>{last.todo}</p>
        {#if last.said !== undefined}
          <p class="text-muted-foreground wrap-anywhere">{last.said}</p>
        {/if}
      {/if}
    {/if}
  </div>

  <form
    {...form.enhance(async (sending) => {
      since = new Date().toISOString();
      failure = undefined;

      failure = await attempt(async () => {
        await sending.submit();

        if (Predicate.isTagged(form.result, "Answered")) {
          onanswered?.();
        }
      }, "Check again");
    })}
    class="flex flex-wrap items-center gap-x-3.5 gap-y-2 max-sm:grid"
  >
    <WorkButton
      type="submit"
      {variant}
      class="max-sm:h-12"
      isWorking={isChecking && !isStopped}
      isBlocked={isStopped}
      isSaid>Check it answers</WorkButton
    >
    <p class="text-muted-foreground">
      <span role="status">
        {#if isStopped}
          goodbots is stopped. Start it to go on.
        {:else if isChecking}
          Waiting for an answer. A model gets 30 seconds.
        {:else}
          Sends one short message.
        {/if}
      </span>
      {#if isChecking && !isStopped}<Elapsed {since} />{/if}
    </p>
  </form>
</div>
