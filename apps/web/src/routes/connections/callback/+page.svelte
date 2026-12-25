<script lang="ts">
  import { Predicate } from "effect";
  import { onMount } from "svelte";
  import { goto, replaceState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { attempt } from "#lib/attempt.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { stateIn, tellFailed } from "#lib/connections/sign-in-tabs.ts";
  import { finishSignIn } from "#lib/tools/tools.remote.ts";

  let failure = $state<string>();
  let signedInTo = $state<string>();

  // The page asks for it, not the visit: opening the address elsewhere, or a preview of it, ends no sign-in.
  onMount(async () => {
    const { href, search } = location;

    if (search === "") {
      return goto(resolve("/tools"), { replaceState: true });
    }

    let declined: string | undefined;

    const why = await attempt(async () => {
      const finished = await finishSignIn(href);

      if (Predicate.isTagged(finished, "SignedIn")) {
        signedInTo = finished.connectionId;
      } else {
        declined = finished.why;
      }
    }, "Sign in again");

    // What it holds is for goodbots alone, and works once at most: loading the page again, or Back, never brings it up.
    await replaceState(resolve("/connections/callback"), {});

    failure = why ?? declined;

    if (failure !== undefined) {
      tellFailed({ state: stateIn(href), why: failure, isDeclined: declined !== undefined });
    }
  });
</script>

<PageTitle title="Sign in" />

<PageColumn>
  <div role="status" class="grid gap-4">
    {#if signedInTo !== undefined}
      <Headline>You're signed in to {signedInTo}</Headline>
      <p class="text-sm text-muted-foreground">You can close this tab.</p>
    {:else if failure === undefined}
      <Headline>Signing you in…</Headline>
    {:else}
      <Headline>You aren't signed in</Headline>
      <p class="text-sm">{failure}</p>
      <p class="text-sm">
        <a href={resolve("/tools")} class="underline underline-offset-4">Back to Tools</a>
      </p>
    {/if}
  </div>
</PageColumn>
