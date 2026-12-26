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
  import WorkButton from "#lib/page/WorkButton.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { changeConnection, signOut } from "#lib/tools/tools.remote.ts";

  interface Props {
    /** The connection's name. */
    connectionId: string;
    isOn: boolean;
    /** Whether you signed in to it with your browser, and that lasts. */
    isSignedIn: boolean;
    /** Runs `act`, which removes it and says whether it is gone, for the page to place the focus. */
    onRemove: (act: () => Promise<boolean>) => Promise<void>;
    /** Runs once you signed out, when its button is gone and the focus with it. */
    onSignedOut: () => void;
  }

  let { connectionId, isOn, isSignedIn, onRemove, onSignedOut }: Props = $props();

  let isRemoving = $state(false);
  let doing = $state<"turning" | "leaving" | "removing">();
  let failure = $state<string>();

  const turnSays = $derived(isOn ? "Turn off" : "Turn on");

  /** Runs `act` unless something runs already. */
  async function run(what: typeof doing, act: () => Promise<void>, again: string) {
    if (doing !== undefined) {
      return false;
    }

    doing = what;
    failure = await attempt(act, again);
    doing = undefined;

    return failure === undefined;
  }

  const turn = () =>
    run(
      "turning",
      () => changeConnection({ connectionId, change: isOn ? "turned off" : "turned on" }),
      isOn ? "Turn it off again" : "Turn it on again",
    );

  /** `signOut` takes the button away, and the focus with it. */
  async function leave() {
    if (await run("leaving", () => signOut(connectionId), "Sign out again")) {
      onSignedOut();
    }
  }

  const remove = () =>
    run("removing", () => changeConnection({ connectionId, change: "removed" }), "Remove it again");
</script>

<div class="mt-2 -ml-2.5 flex flex-wrap items-center gap-x-1">
  <WorkButton
    variant="ghost"
    size="sm"
    class="text-muted-foreground max-sm:h-11"
    aria-label="{turnSays} {connectionId}"
    isWorking={doing === "turning"}
    isBlocked={doing !== undefined}
    onclick={turn}>{turnSays}</WorkButton
  >
  {#if isSignedIn}
    <WorkButton
      variant="ghost"
      size="sm"
      class="text-muted-foreground max-sm:h-11"
      aria-label="Sign out of {connectionId}"
      isWorking={doing === "leaving"}
      isBlocked={doing !== undefined}
      onclick={leave}>Sign out</WorkButton
    >
  {/if}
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
        <WorkButton
          variant="destructive"
          isWorking={doing === "removing"}
          isBlocked={doing !== undefined}
          onclick={() => onRemove(remove)}>Remove</WorkButton
        >
      </DialogFooter>
    </DialogContent>
  </Dialog>
</div>
{#if failure !== undefined && !isRemoving}
  <p role="alert" class="pt-2 text-destructive"><ProblemText why={failure} fix={undefined} /></p>
{/if}
