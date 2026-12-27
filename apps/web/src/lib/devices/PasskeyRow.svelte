<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import { action } from "#lib/action.svelte.ts";
  import type { PasskeyView } from "#lib/devices/passkeys.remote.ts";
  import { removePasskey } from "#lib/devices/passkeys.remote.ts";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    passkey: PasskeyView;
    /** Runs once it is removed, as its row goes. */
    onremove: () => void;
  }

  let { passkey, onremove }: Props = $props();

  const removing = action(async () => {
    await removePasskey(passkey.id);
    onremove();
  });
</script>

<li class="flex flex-wrap items-center gap-x-3 py-1.5">
  <div class="min-w-0 flex-1 gap-x-4 gap-y-0.5 max-sm:grid sm:flex sm:items-baseline">
    <p class="min-w-0 flex-1 text-sm wrap-anywhere">{passkey.name}</p>
    <p class="text-xs wrap-anywhere text-muted-foreground">
      {#if passkey.elsewhere}Only works at {passkey.elsewhere}, added{:else}Added{/if}
      <Age at={passkey.addedAt} />
    </p>
  </div>
  <Button
    variant="ghost"
    size="sm"
    class="-mr-2.5 text-muted-foreground aria-disabled:opacity-50 max-sm:h-11"
    aria-label="Remove the passkey of {passkey.name}"
    aria-disabled={removing.isWorking}
    onclick={removing.run}>Remove</Button
  >
  {#if removing.failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{removing.failure}</p>
  {/if}
</li>
