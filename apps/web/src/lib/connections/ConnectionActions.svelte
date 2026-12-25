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
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { changeConnection } from "#lib/tools/tools.remote.ts";

  interface Props {
    /** The connection's name. */
    connectionId: string;
    isOn: boolean;
    /** Runs `act`, which removes it and says whether it is gone, for the page to place the focus. */
    onRemove: (act: () => Promise<boolean>) => Promise<void>;
  }

  let { connectionId, isOn, onRemove }: Props = $props();

  let isRemoving = $state(false);
  let isChanging = $state(false);
  let failure = $state<string>();

  /** Runs `act` unless something runs already: `disabled` would drop the focus a failed one needs to try again. */
  async function run(act: () => Promise<void>, again: string) {
    if (isChanging) {
      return false;
    }

    isChanging = true;
    failure = await attempt(act, again);
    isChanging = false;

    return failure === undefined;
  }

  const turn = () =>
    run(
      () => changeConnection({ connectionId, change: isOn ? "turned off" : "turned on" }),
      isOn ? "Turn it off again" : "Turn it on again",
    );

  const remove = () =>
    run(() => changeConnection({ connectionId, change: "removed" }), "Remove it again");
</script>

<div class="mt-2 -ml-2.5 flex flex-wrap items-center gap-x-1">
  <Button
    variant="ghost"
    size="sm"
    class="text-muted-foreground aria-disabled:opacity-50 max-sm:h-11"
    aria-label="{isOn ? 'Turn off' : 'Turn on'} {connectionId}"
    aria-disabled={isChanging}
    onclick={turn}>{isOn ? "Turn off" : "Turn on"}</Button
  >
  <Dialog bind:open={isRemoving} onOpenChange={() => (failure = undefined)}>
    <DialogTrigger>
      {#snippet child({ props })}
        <Button
          {...props}
          variant="ghost"
          size="sm"
          class="text-muted-foreground max-sm:h-11"
          aria-label="Remove {connectionId}">Remove</Button
        >
      {/snippet}
    </DialogTrigger>
    <DialogContent
      showCloseButton={false}
      class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
    >
      <DialogHeader>
        <DialogTitle>Remove {connectionId}?</DialogTitle>
        <DialogDescription>
          Your agents lose its tools, and its line leaves goodbots.yaml. Your rules for it and its
          saved secrets stay.
        </DialogDescription>
      </DialogHeader>
      {#if failure !== undefined}
        <p role="alert" class="text-sm text-destructive">
          <ProblemText why={failure} fix={undefined} />
        </p>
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
          aria-disabled={isChanging}
          onclick={() => onRemove(remove)}>{isChanging ? "Removing" : "Remove"}</Button
        >
      </DialogFooter>
    </DialogContent>
  </Dialog>
</div>
{#if failure !== undefined && !isRemoving}
  <p role="alert" class="pt-2 text-destructive"><ProblemText why={failure} fix={undefined} /></p>
{/if}
