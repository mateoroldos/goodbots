<script lang="ts">
  import { ownerOf } from "@goodbots/domain/provider";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { Predicate } from "effect";
  import { attempt } from "#lib/attempt.ts";
  import type { ConnectedProvider } from "#lib/models/connected-provider.ts";
  import type { connectKey } from "#lib/models/models.remote.ts";
  import { installModel } from "#lib/models/models.remote.ts";
  import NoAnswer from "#lib/models/NoAnswer.svelte";
  import { keyPages, providerName } from "#lib/models/provider-name.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    form: ReturnType<typeof connectKey.for>;
    /** The page's main button, unless something else is by now. */
    variant?: "default" | "outline";
    /** Runs once the key's provider answered. */
    onconnected: (connected: ConnectedProvider) => void | Promise<void>;
  }

  let { form, variant = "default", onconnected }: Props = $props();

  const id = $props.id();

  let failure = $state<string>();

  const isChecking = $derived(form.pending > 0);
  const issues = $derived(form.fields._key.issues() ?? []);
  const owner = $derived(ownerOf((form.fields._key.value() ?? "").trim()));
  const { openAi } = $derived(await installModel());
  const who = $derived(owner === "openai" ? openAi : owner && providerName(owner));
</script>

<form
  {...form.enhance(async ({ element, submit }) => {
    failure = await attempt(async () => {
      await submit();

      if (Predicate.isTagged(form.result, "Connected")) {
        element.reset();
        await onconnected(form.result);
      } else {
        element.querySelector("input")?.focus();
      }
    }, "Connect it again");
  })}
  class="grid grid-cols-1 gap-2"
>
  <Label for="{id}-key">API key</Label>
  <div class="flex gap-2">
    <!-- Hidden as a password is, and no password manager's to fill in or keep. -->
    <Input
      id="{id}-key"
      {...form.fields._key.as("password")}
      class="max-sm:h-11"
      autocomplete="new-password"
      data-1p-ignore
      data-bwignore
      data-lpignore="true"
      required
      aria-describedby="{id}-help {id}-problem"
    />
    <WorkButton type="submit" {variant} class="max-sm:h-11" isWorking={isChecking}
      >Connect</WorkButton
    >
  </div>
  <p id="{id}-help" class="text-muted-foreground">
    {#if isChecking && who}
      Asking {who}. It gets 30 seconds.
    {:else if who}
      This key goes to {who}. goodbots sends one short message with it, and keeps it if an answer
      comes.
    {:else}
      Make one at {#each keyPages as { provider, url }, index (provider)}{index === 0
          ? ""
          : index === keyPages.length - 1
            ? " or "
            : ", "}<a
          href={url}
          target="_blank"
          rel="external noopener noreferrer"
          class="text-foreground underline underline-offset-4">{providerName(provider)}</a
        >{/each}, and paste it here.
    {/if}
  </p>
  <div id="{id}-problem" role="alert" class="empty:hidden">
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
