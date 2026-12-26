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
  import ChooseProvider from "#lib/models/ChooseProvider.svelte";
  import { chooseProvider, removeKey } from "#lib/models/models.remote.ts";
  import type { listProviders } from "#lib/models/models.remote.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    provider: Awaited<ReturnType<typeof listProviders>>[number];
    /** Runs once its key is deleted or your agents think with it, as what you pressed goes. */
    onchanged: () => void;
  }

  let { provider: one, onchanged }: Props = $props();

  let isBusy = $state(false);
  let isRemoving = $state(false);
  let isRemoved = false;
  let failure = $state<string>();

  async function remove() {
    if (isBusy || one.provider === "chatgpt") {
      return;
    }

    const { provider } = one;

    isBusy = true;

    failure = await attempt(async () => {
      await removeKey(provider);
      isRemoved = true;
      isRemoving = false;
    }, "Try again");

    isBusy = false;
  }
</script>

<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
  <div class="min-w-0 flex-1 max-sm:basis-full">
    <p class="font-medium">
      {one.name}
      {#if one.isChosen}
        <span class="font-normal text-muted-foreground"
          >{one.isSetUp ? "in use" : "named in goodbots.yaml"}</span
        >
      {/if}
    </p>
    <p class="text-xs text-muted-foreground wrap-anywhere">
      <span class="font-mono">{one.model}</span> · {one.access}
    </p>
  </div>
  {#if !one.isChosen}
    <ChooseProvider
      form={chooseProvider.for(`row-${one.provider}`)}
      provider={one.provider}
      onconnected={onchanged}>Use {one.name}</ChooseProvider
    >
  {/if}
  {#if one.hasSavedKey}
    <Dialog bind:open={isRemoving} onOpenChange={() => (failure = undefined)}>
      <DialogTrigger>
        {#snippet child({ props })}
          <Button
            {...props}
            variant="ghost"
            size="sm"
            class="text-muted-foreground max-sm:-ml-2.5 max-sm:h-11 sm:-mr-2.5"
            aria-label="Remove the key for {one.name}">Remove key</Button
          >
        {/snippet}
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (isRemoved) {
            event.preventDefault();
            onchanged();
          }
        }}
        class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
      >
        <DialogHeader>
          <DialogTitle>Remove the key for {one.name}?</DialogTitle>
          <DialogDescription>
            goodbots deletes it here and can’t show it again. {one.isChosen
              ? "Your agents can’t answer until you connect another."
              : "Agents whose file names it can’t answer until you give another."}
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
          <WorkButton variant="destructive" isWorking={isBusy} onclick={remove}
            >Remove key</WorkButton
          >
        </DialogFooter>
      </DialogContent>
    </Dialog>
  {/if}
</li>
