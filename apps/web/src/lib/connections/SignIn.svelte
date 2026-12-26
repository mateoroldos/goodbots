<script lang="ts">
  import { Predicate } from "effect";
  import { onMount, tick } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
  } from "@goodbots/ui/ui/dialog";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { attempt } from "#lib/attempt.ts";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { onFailedSignIn, stateIn } from "#lib/connections/sign-in-tabs.ts";
  import { finishSignIn, startSignIn } from "#lib/tools/tools.remote.ts";

  interface Props {
    /** The connection's name. */
    connectionId: string;
    /** The host it is at, which gets what you allow. */
    address: string;
    /** Whether an earlier sign-in ended. */
    isAgain: boolean;
    /** Whether it opens by itself, as you just added the connection. */
    opensAtOnce: boolean;
    /** Runs once it opened by itself. */
    onOpened: () => void;
    /** Runs once you signed in, when this is gone from the page and the focus with it. */
    onSignedIn: () => void;
  }

  let { connectionId, address, isAgain, opensAtOnce, onOpened, onSignedIn }: Props = $props();

  const uid = $props.id();

  let open = $state(false);
  let isBusy = $state(false);
  let isSignedIn = $state(false);

  /** Why the last try didn't sign you in: something failed, or you said no there. */
  let failure = $state<{ readonly why: string; readonly isDeclined: boolean }>();

  /** The host you said no at. */
  let declinedAt = $state<string>();

  let started = $state<Awaited<ReturnType<typeof startSignIn>>>();
  let pasted = $state("");
  let main = $state<HTMLElement | null>(null);

  /** Ends this try: its address is spent, so another starts over. */
  async function fail(why: string, isDeclined = false) {
    failure = { why, isDeclined };
    declinedAt = isDeclined ? started?.host : undefined;
    started = undefined;
    await tick();
    main?.focus();
  }

  /** Runs `act` unless something runs already: `disabled` would drop the focus a failed one needs to try again. */
  async function run(act: () => Promise<void>, again: string) {
    if (isBusy) {
      return;
    }

    isBusy = true;
    const why = await attempt(act, again);
    isBusy = false;

    await (why === undefined ? undefined : fail(why));
  }

  /** `known` is the host you just read of: its page opens at once. */
  function start(known?: string) {
    open = true;

    return run(async () => {
      failure = undefined;
      started = undefined;
      pasted = "";
      started = await startSignIn(connectionId);
      await tick();
      main?.focus();

      // A browser that lets no page open by itself leaves you the button.
      if (started.host === known) {
        window.open(started.goTo, "_blank", "noopener,noreferrer");
      }
    }, "Try again");
  }

  const finish = () =>
    run(async () => {
      const finished = await finishSignIn(pasted);

      if (!Predicate.isTagged(finished, "SignedIn")) {
        return fail(finished.why, Predicate.isTagged(finished, "Declined"));
      }

      isSignedIn = true;
      open = false;
    }, "Try again");

  onMount(() => {
    if (opensAtOnce) {
      onOpened();
      void start();
    }

    return onFailedSignIn(({ state, why, isDeclined }) => {
      if (started !== undefined && stateIn(started.goTo) === state) {
        void fail(why, isDeclined);
      }
    });
  });
</script>

<Button
  variant="outline"
  size="sm"
  class="max-sm:h-11"
  aria-label="Sign in to {connectionId}{isAgain ? ' again' : ''}"
  onclick={() => start()}>{isAgain ? "Sign in again" : "Sign in"}</Button
>

<!-- It closes by itself when the other tab ends the sign-in: this component is there only while one is needed. -->
<Dialog bind:open>
  <DialogContent
    showCloseButton={false}
    onCloseAutoFocus={(event) => {
      // The button that opened it is gone too. It goes away while open when the other tab ends the sign-in.
      if (isSignedIn || open) {
        event.preventDefault();
        onSignedIn();
      }
    }}
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
  >
    <DialogHeader>
      <DialogTitle>Sign in to {connectionId}</DialogTitle>
      <DialogDescription aria-live="polite">
        {#if started}
          Allow goodbots
          {#if started.host !== address}
            on <span class="font-medium break-words text-foreground">{started.host}</span>,
          {/if}
          in the tab that opens. What you allow goes to
          <span class="font-medium break-words text-foreground">{address}</span>, so go on only if
          you trust it.
        {:else if failure === undefined}
          Finding out where you sign in…
        {:else if failure.isDeclined}
          You said no: {failure.why}
        {:else}
          You aren't signed in.
        {/if}
      </DialogDescription>
    </DialogHeader>

    <p role="alert" class="text-sm text-destructive empty:hidden">
      {#if failure && !failure.isDeclined}<ProblemText why={failure.why} fix={undefined} />{/if}
    </p>

    {#if started}
      <details open={!started.comesBack} class="text-sm">
        <summary
          class="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
          >The page didn't open?</summary
        >
        <form
          class="mt-3 grid gap-2"
          onsubmit={(event) => {
            event.preventDefault();
            void finish();
          }}
        >
          <Label for="{uid}-pasted">Copy the address that tab ended on, and paste it here</Label>
          <div class="flex gap-2">
            <Input
              id="{uid}-pasted"
              bind:value={pasted}
              placeholder="http://127.0.0.1…/connections/callback?…"
              autocomplete="off"
              spellcheck="false"
              required
            />
            <Button
              type="submit"
              variant="outline"
              class="aria-disabled:opacity-50 max-sm:h-11"
              aria-disabled={isBusy}>{isBusy ? "Finishing" : "Finish"}</Button
            >
          </div>
        </form>
      </details>
    {/if}

    <DialogFooter>
      <DialogClose>
        {#snippet child({ props })}
          <Button variant="outline" {...props}>Cancel</Button>
        {/snippet}
      </DialogClose>
      {#if started}
        <Button
          bind:ref={main}
          href={started.goTo}
          target="_blank"
          rel="external noopener noreferrer">Open {started.host}</Button
        >
      {:else if failure !== undefined}
        <Button bind:ref={main} onclick={() => start(declinedAt)}>Try again</Button>
      {/if}
    </DialogFooter>
  </DialogContent>
</Dialog>
