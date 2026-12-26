<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { attempt } from "#lib/attempt.ts";
  import type { DeviceView } from "#lib/devices/devices.remote.ts";
  import { signOutDevice } from "#lib/devices/devices.remote.ts";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    device: DeviceView;
    /** Runs once another device is signed out, as its row goes. */
    onsignout: () => void;
  }

  let { device, onsignout }: Props = $props();

  let isBusy = $state(false);
  let failure = $state<string>();

  async function signOut() {
    if (isBusy) {
      return;
    }

    isBusy = true;

    failure = await attempt(async () => {
      await signOutDevice(device.id);

      if (device.isThis) {
        location.reload();
      } else {
        onsignout();
      }
    }, "Try again");

    isBusy = false;
  }
</script>

<li class="flex flex-wrap items-center gap-x-3 py-1.5">
  <div class="min-w-0 flex-1 gap-x-4 gap-y-0.5 max-sm:grid sm:flex sm:items-baseline">
    <p class="min-w-0 flex-1 text-sm wrap-anywhere">{device.name}</p>
    <p class="text-xs text-muted-foreground tabular-nums">
      {#if device.isThis}
        This one
      {:else}
        Last used <Age at={device.usedAt} />, signed in <Age at={device.signedInAt} />
      {/if}
    </p>
  </div>
  <Button
    variant="ghost"
    size="sm"
    class="-mr-2.5 text-muted-foreground aria-disabled:opacity-50 max-sm:h-11"
    aria-label="Sign out {device.isThis ? 'this one' : device.name}"
    aria-disabled={isBusy}
    onclick={signOut}>Sign out</Button
  >
  {#if failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{failure}</p>
  {/if}
</li>
