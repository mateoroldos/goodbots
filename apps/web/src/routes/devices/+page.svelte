<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import { attempt } from "#lib/attempt.ts";
  import DeviceRow from "#lib/devices/DeviceRow.svelte";
  import { listDevices, signOutOthers } from "#lib/devices/devices.remote.ts";
  import { listPasskeys } from "#lib/devices/passkeys.remote.ts";
  import PasskeySection from "#lib/devices/PasskeySection.svelte";
  import CommandLine from "#lib/models/CommandLine.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageSection from "#lib/page/PageSection.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  // A link can sign one in while you look.
  afterActivity(() => [listDevices(), listPasskeys()]);

  const devices = $derived(await listDevices());
  const passkeys = $derived(await listPasskeys());

  let headline = $state<HTMLElement>();
  let isBusy = $state(false);
  let failure = $state<string>();

  async function signOutAll() {
    if (isBusy) {
      return;
    }

    isBusy = true;

    failure = await attempt(async () => {
      await signOutOthers();
      headline?.focus();
    }, "Try again");

    isBusy = false;
  }
</script>

<PageTitle title="Devices" />

<PageColumn>
  <header class="flex items-center justify-between gap-4 max-sm:flex-wrap">
    <Headline bind:ref={headline}>
      {devices.length === 1
        ? "Only this device is signed in"
        : `${devices.length} devices are signed in`}
    </Headline>
    {#if devices.length > 2}
      <Button
        variant="outline"
        class="aria-disabled:opacity-50 max-sm:h-11"
        aria-disabled={isBusy}
        onclick={signOutAll}>Sign out all others</Button
      >
    {/if}
  </header>

  {#if failure !== undefined}
    <p role="alert" class="text-sm text-destructive">{failure}</p>
  {/if}

  <section class="grid grid-cols-1 gap-4">
    <ul aria-label="Signed in" class="divide-y">
      {#each devices as device (device.id)}
        <DeviceRow {device} onsignout={() => headline?.focus()} />
      {/each}
    </ul>
    <p class="max-w-prose text-sm text-muted-foreground">
      Each one reads everything in goodbots and approves as you. Once signed out, it needs a new
      link{passkeys?.length ? ", or a passkey," : ""} to come back.
    </p>
  </section>

  {#if passkeys !== undefined}
    <PasskeySection {passkeys} />
  {/if}

  <PageSection title="Sign in another">
    <div class="grid max-w-88 gap-2">
      <p class="text-sm text-muted-foreground">
        Where goodbots runs, in its folder, make a link and open it on the other device:
      </p>
      <CommandLine command="bun run open" />
    </div>
  </PageSection>
</PageColumn>
