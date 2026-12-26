<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
  } from "@goodbots/ui/ui/dialog";
  import { attempt } from "#lib/attempt.ts";
  import { disconnectTelegram } from "#lib/channels/channels.remote.ts";

  interface Props {
    /** Runs once it is disconnected, when the button that opened this is gone. `isGone` is false when the bot stays. */
    ondisconnected: (isGone: boolean) => void;
  }

  let { ondisconnected }: Props = $props();

  let isOpen = $state(false);
  let isBusy = $state(false);
  let failure = $state<string>();

  async function disconnect() {
    if (isBusy) {
      return;
    }

    isBusy = true;

    failure = await attempt(async () => {
      const { isGone } = await disconnectTelegram();

      isOpen = false;
      ondisconnected(isGone);
    }, "Disconnect it again");

    isBusy = false;
  }
</script>

<Dialog bind:open={isOpen} onOpenChange={() => (failure = undefined)}>
  <DialogTrigger>
    {#snippet child({ props })}
      <Button
        {...props}
        variant="ghost"
        class="-ml-2.5 self-start text-muted-foreground max-sm:h-11">Disconnect</Button
      >
    {/snippet}
  </DialogTrigger>
  <DialogContent
    showCloseButton={false}
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
  >
    <DialogHeader>
      <DialogTitle>Disconnect Telegram?</DialogTitle>
      <DialogDescription>
        goodbots forgets your chat and the token it saved. Your threads stay, and so does the bot in
        Telegram: its token works until you delete the bot or change the token with BotFather.
      </DialogDescription>
    </DialogHeader>
    {#if failure !== undefined}
      <p role="alert" class="text-sm text-destructive">{failure}</p>
    {/if}
    <DialogFooter>
      <DialogClose>
        {#snippet child({ props })}
          <Button variant="outline" {...props}>Cancel</Button>
        {/snippet}
      </DialogClose>
      <Button
        variant="destructive"
        class="aria-disabled:opacity-50"
        aria-disabled={isBusy}
        onclick={disconnect}>{isBusy ? "Disconnecting" : "Disconnect"}</Button
      >
    </DialogFooter>
  </DialogContent>
</Dialog>
