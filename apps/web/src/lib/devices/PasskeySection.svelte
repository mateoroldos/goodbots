<script lang="ts">
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
  import { Predicate } from "effect";
  import { attempt } from "#lib/attempt.ts";
  import { makePasskey } from "#lib/devices/passkey.ts";
  import PasskeyRow from "#lib/devices/PasskeyRow.svelte";
  import type { PasskeyView } from "#lib/devices/passkeys.remote.ts";
  import { addPasskey, startAddingPasskey } from "#lib/devices/passkeys.remote.ts";
  import PageSection from "#lib/page/PageSection.svelte";

  let { passkeys }: { passkeys: ReadonlyArray<PasskeyView> } = $props();

  let isBusy = $state(false);
  let isTooOld = $state(false);
  let failure = $state<string>();
  let button = $state<HTMLElement | null>(null);

  async function add() {
    if (isBusy) {
      return;
    }

    isBusy = true;
    isTooOld = false;

    let unmade: string | undefined;

    const failed = await attempt(async () => {
      const started = await startAddingPasskey();

      if (!Predicate.isTagged(started, "Started")) {
        isTooOld = true;

        return;
      }

      const { answer, why } = await makePasskey(started);

      if (answer) {
        await addPasskey(answer);
      }

      unmade = why;
    }, "Try again");

    failure = failed ?? unmade;
    isBusy = false;
  }
</script>

<PageSection title="Passkeys">
  <div class="grid gap-3">
    {#if passkeys.length > 0}
      <ul aria-label="Passkeys" class="divide-y">
        {#each passkeys as passkey (passkey.id)}
          <PasskeyRow {passkey} onremove={() => button?.focus()} />
        {/each}
      </ul>
    {/if}
    <p class="max-w-prose text-sm text-muted-foreground">
      {passkeys.length === 0
        ? "Sign in with your face, your finger or your screen lock, without a new link."
        : "Removing one signs out the devices it signed in."}
    </p>
    <Button
      bind:ref={button}
      variant="outline"
      class="justify-self-start aria-disabled:opacity-50 max-sm:h-11"
      aria-disabled={isBusy}
      onclick={add}>Add a passkey</Button
    >
    <div role="status" class="text-sm empty:hidden">
      {#if isTooOld}
        <p class="max-w-prose">
          To add one, this device has to have signed in within the last ten minutes.
          <!-- A full load: the page has to ask who this browser is. -->
          <a
            href="{resolve('/sign-in')}#next={resolve('/devices')}"
            data-sveltekit-reload
            class="underline underline-offset-4">Sign in again</a
          >, then add it.
        </p>
      {/if}
    </div>
    {#if failure !== undefined}
      <p role="alert" class="text-sm text-destructive">{failure}</p>
    {/if}
  </div>
</PageSection>
