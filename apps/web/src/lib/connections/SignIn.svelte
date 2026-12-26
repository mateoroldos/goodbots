<script lang="ts">
  import { Predicate } from "effect";
  import { onMount } from "svelte";
  import { Button } from "@goodbots/ui/ui/button";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
  } from "@goodbots/ui/ui/dialog";
  import { Input } from "@goodbots/ui/ui/input";
  import { Label } from "@goodbots/ui/ui/label";
  import { attempt } from "#lib/attempt.ts";
  import { late } from "#lib/late.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import Working from "#lib/page/Working.svelte";
  import Elapsed from "#lib/time/Elapsed.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import { onNews, stateIn } from "#lib/connections/sign-in-tabs.ts";
  import { finishSignIn, startSignIn } from "#lib/tools/tools.remote.ts";

  interface Props {
    /** The connection's name. */
    connectionId: string;
    /** What you call the service. */
    service: string;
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

  let { connectionId, service, address, isAgain, opensAtOnce, onOpened, onSignedIn }: Props =
    $props();

  const uid = $props.id();

  let open = $state(false);
  let isBusy = $state(false);
  let isSignedIn = $state(false);

  /** How far it is. `waiting`: for you, in the tab you opened. */
  let step = $state<"finding" | "ready" | "waiting" | "finishing" | "failed">("finding");

  /** Why the last try didn't sign you in: something failed, or you said no there. */
  let failure = $state<{ readonly why: string; readonly isDeclined: boolean }>();

  /** The host you said no at. */
  let declinedAt = $state<string>();

  let started = $state<Awaited<ReturnType<typeof startSignIn>>>();
  let since = $state("");
  let pasted = $state("");
  let main = $state<HTMLElement | null>(null);

  const isWorking = $derived(step === "finding" || step === "finishing");
  const isSlow = late(() => open && isWorking);

  const does = $derived(
    step === "failed"
      ? "Try again"
      : step === "waiting" || step === "finishing"
        ? "Open it again"
        : "Open the sign-in page",
  );

  function goOn(to: typeof step) {
    // What has the focus can go with the step. This button stays.
    main?.focus();
    step = to;
    since = new Date().toISOString();
  }

  /** Ends this try: its address is spent, so another starts over. */
  function fail(why: string, isDeclined = false) {
    failure = { why, isDeclined };
    declinedAt = isDeclined ? started?.host : undefined;
    started = undefined;
    goOn("failed");
  }

  /** Runs `act` unless something runs already: `disabled` would drop the focus a failed one needs to try again. */
  async function run(act: () => Promise<void>, again: string) {
    if (isBusy) {
      return;
    }

    isBusy = true;
    const why = await attempt(act, again);
    isBusy = false;

    if (why !== undefined) {
      fail(why);
    }
  }

  /** Opens the service's page in a tab of its own, which can't reach this one. */
  function visit(goTo: string) {
    window.open(goTo, "_blank", "noopener,noreferrer");
    goOn("waiting");
  }

  /** `known` is the host you just read of: its page opens at once, while the browser still lets your press open one. */
  function start(known?: string) {
    open = true;

    return run(async () => {
      failure = undefined;
      started = undefined;
      pasted = "";
      goOn("finding");
      started = await startSignIn(connectionId);

      if (open && started.host === known && navigator.userActivation.isActive) {
        visit(started.goTo);
      } else {
        goOn("ready");
      }
    }, "Try again");
  }

  const finish = () =>
    run(async () => {
      goOn("finishing");
      const finished = await finishSignIn(pasted);

      if (!Predicate.isTagged(finished, "SignedIn")) {
        return fail(finished.why, Predicate.isTagged(finished, "Declined"));
      }

      isSignedIn = true;
      open = false;
    }, "Try again");

  function press() {
    if (step === "failed") {
      void start(declinedAt);
    } else if (started !== undefined && !isWorking) {
      visit(started.goTo);
    }
  }

  onMount(() => {
    if (opensAtOnce) {
      onOpened();
      void start();
    }

    return onNews((news) => {
      if (started === undefined || stateIn(started.goTo) !== news.state) {
        return;
      }

      if (Predicate.isTagged(news, "Finishing")) {
        goOn("finishing");
      } else {
        fail(news.why, news.isDeclined);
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
    onOpenAutoFocus={(event) => {
      event.preventDefault();
      main?.focus();
    }}
    onCloseAutoFocus={(event) => {
      // The button that opened it is gone too. It goes away while open when the other tab ends the sign-in.
      if (isSignedIn || open) {
        event.preventDefault();
        onSignedIn();
      }
    }}
    class="ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100"
  >
    <DialogTitle>Sign in to {service}</DialogTitle>

    <!-- As tall in every state, so the button under it keeps its place. -->
    <div class="grid min-h-20 content-start max-sm:min-h-24 gap-3">
      <DialogDescription
        aria-live="polite"
        class={failure?.isDeclined === false ? "text-destructive" : undefined}
      >
        {#if failure}
          {failure.isDeclined ? "You said no:" : ""}
          <ProblemText why={failure.why} fix={undefined} />
        {:else if step === "ready" && started}
          {@render host(started.host)} will ask whether goodbots may use your account.
          {#if started.host === address}
            Go on only if you trust it.
          {:else}
            The access goes to {@render host(address)}, so go on only if you trust both.
          {/if}
        {:else if step === "waiting"}
          Waiting for you to allow goodbots in the tab that opened.
        {:else if isSlow.current}
          <Working class="inline" />
          {step === "finding" ? "Finding out where you sign in" : "Signing you in"}
          <!-- Read aloud, it would be every second. -->
          <span aria-hidden="true"><Elapsed {since} /></span>
        {/if}
      </DialogDescription>

      {#if step === "waiting" && started}
        <details open={!started.comesBack} class="text-sm">
          <summary
            class="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
            >That tab ended on an error?</summary
          >
          <form
            class="mt-3 grid gap-2"
            onsubmit={(event) => {
              event.preventDefault();
              void finish();
            }}
          >
            <Label for="{uid}-pasted">Copy its address, and paste it here</Label>
            <div class="flex gap-2">
              <Input
                id="{uid}-pasted"
                bind:value={pasted}
                placeholder="http://127.0.0.1…/connections/callback?…"
                autocomplete="off"
                spellcheck="false"
                required
              />
              <Button type="submit" variant="outline" class="max-sm:h-11">Finish</Button>
            </div>
          </form>
        </details>
      {/if}
    </div>

    <DialogFooter>
      <DialogClose>
        {#snippet child({ props })}
          <Button variant="outline" {...props}>Cancel</Button>
        {/snippet}
      </DialogClose>
      <!-- One button throughout, so it keeps the focus and its place. Once the tab is open, the work is there. The words above
           have the spinner. -->
      <WorkButton
        bind:ref={main}
        variant={step === "waiting" || step === "finishing" ? "outline" : "default"}
        class="min-w-42"
        isBlocked={isWorking}
        onclick={({ detail }) => {
          // The second click of a double one finds the tab open already.
          if (step !== "waiting" || detail < 2) {
            press();
          }
        }}>{does}</WorkButton
      >
    </DialogFooter>
  </DialogContent>
</Dialog>

{#snippet host(name: string)}<span class="font-medium break-words text-foreground">{name}</span
  >{/snippet}
