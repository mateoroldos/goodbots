<script lang="ts">
  import type { Provider } from "@goodbots/domain/provider";
  import { Predicate } from "effect";
  import type { Snippet } from "svelte";
  import { attempt } from "#lib/attempt.ts";
  import type { ConnectedProvider } from "#lib/models/connected-provider.ts";
  import type { chooseProvider } from "#lib/models/models.remote.ts";
  import NoAnswer from "#lib/models/NoAnswer.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    form: ReturnType<typeof chooseProvider.for>;
    provider: Provider;
    /** Runs once it answered and your agents think with it. */
    onconnected: (connected: ConnectedProvider) => void | Promise<void>;
    /** The id of what says why you would. */
    describedby?: string;
    /** What the button says. */
    children: Snippet;
  }

  let { form, provider, onconnected, describedby, children }: Props = $props();

  let failure = $state<string>();

  const isChecking = $derived(form.pending > 0);
  const issues = $derived(form.fields.allIssues() ?? []);
</script>

<!-- Has your agents think with a provider, if it answers. -->
<form
  {...form.enhance(async ({ submit }) => {
    failure = await attempt(async () => {
      await submit();

      if (Predicate.isTagged(form.result, "Connected")) {
        await onconnected(form.result);
      }
    }, "Try again");
  })}
  class="grid grid-cols-1 gap-2"
>
  <input {...form.fields.provider.as("hidden", provider)} />
  <WorkButton
    type="submit"
    variant="outline"
    class="justify-self-start max-sm:h-11"
    isWorking={isChecking}
    aria-describedby={describedby}
  >
    {@render children()}
  </WorkButton>
  <div role="alert" class="empty:hidden">
    {#if !isChecking}
      {#if failure !== undefined}
        <p class="text-destructive">{failure}</p>
      {:else if issues.length > 0}
        {#each issues as { message } (message)}<p class="text-destructive">{message}</p>{/each}
      {:else if Predicate.isTagged(form.result, "Unanswered")}
        <NoAnswer {...form.result} />
      {/if}
    {/if}
  </div>
</form>
