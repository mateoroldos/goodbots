<script lang="ts">
  import { Predicate } from "effect";
  import { onMount } from "svelte";
  import { goto, replaceState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
  import { attempt } from "#lib/attempt.ts";
  import { late } from "#lib/late.svelte.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import Working from "#lib/page/Working.svelte";
  import { stateIn, tellFailed, tellFinishing } from "#lib/connections/sign-in-tabs.ts";
  import Wordmark from "#lib/sidebar/Wordmark.svelte";
  import ProblemText from "#lib/tools/ProblemText.svelte";
  import Elapsed from "#lib/time/Elapsed.svelte";
  import { finishSignIn } from "#lib/tools/tools.remote.ts";

  let ended = $state<Awaited<ReturnType<typeof finishSignIn>>>();

  /** What kept goodbots from saying how it ended. */
  let failure = $state<string>();

  const why = $derived(failure ?? (Predicate.isTagged(ended, "SignedIn") ? undefined : ended?.why));

  /** Which sign-in it ends. */
  let signIn = "";

  const since = new Date().toISOString();
  const isSlow = late(() => ended === undefined && failure === undefined);

  const headline = $derived.by(() => {
    if (failure !== undefined) {
      return "Something went wrong";
    }

    switch (ended?._tag) {
      case undefined:
        return "Signing you in";
      case "SignedIn":
        return `You're signed in to ${ended.service}`;
      case "Declined":
        return "You said no";
      case "Over":
        return "This sign-in is over";
      case "Failed":
        return "You aren't signed in";
    }
  });

  // The page asks for it, not the visit: opening the address elsewhere, or a preview of it, ends no sign-in.
  onMount(async () => {
    const { href, search } = location;

    if (search === "") {
      return goto(resolve("/tools"), { replaceState: true });
    }

    signIn = stateIn(href);

    tellFinishing(signIn);

    failure = await attempt(async () => {
      ended = await finishSignIn(href);
    }, "Sign in again from Tools");

    // What it holds is for goodbots alone, and works once at most: loading the page again, or Back, never brings it up.
    await replaceState(resolve("/connections/callback"), {});

    if (why !== undefined) {
      tellFailed({ state: signIn, why, isDeclined: Predicate.isTagged(ended, "Declined") });
    }
  });

  /** Tells the tab it began in, which would wait for good for an answer this one no longer gets. */
  function leave() {
    if (signIn !== "" && ended === undefined && failure === undefined) {
      tellFailed({
        state: signIn,
        why: "That tab closed before goodbots could say how it ended.",
        isDeclined: false,
      });
    }
  }
</script>

<svelte:window onpagehide={leave} />

<PageTitle title={headline} />

<!-- Everything hangs from the top, so the headline and the sentence keep their place from one state to the next. -->
<main class="flex min-h-svh flex-col items-center px-5 pt-10 pb-6">
  <Wordmark />
  <div role="status" class="group/page mt-[26svh] flex flex-col gap-2">
    {#if ended !== undefined || failure !== undefined}
      <Headline>{headline}</Headline>
      <EmptyScreen action={why === undefined ? undefined : toTools}>
        {#if why === undefined}
          Your agents have its tools from their next turn. You can close this tab.
        {:else}
          <ProblemText {why} fix={undefined} />
        {/if}
      </EmptyScreen>
    {:else if isSlow.current}
      <Headline>{headline}</Headline>
      <EmptyScreen
        ><Working class="mr-1 inline" />goodbots is asking for the access you allowed. <!-- Read aloud, it would be every second. --><span
          aria-hidden="true"><Elapsed {since} /></span
        ></EmptyScreen
      >
    {/if}
  </div>
</main>

{#snippet toTools()}
  <Button href={resolve("/tools")} variant="outline" class="max-sm:h-11">Go to Tools</Button>
{/snippet}
