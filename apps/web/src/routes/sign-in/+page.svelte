<script lang="ts">
  import { onMount } from "svelte";
  import { replaceState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
  import { nextPage } from "#lib/devices/next-page.ts";
  import { usePasskey } from "#lib/devices/passkey.ts";
  import CommandLine from "#lib/models/CommandLine.svelte";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import Wordmark from "#lib/sidebar/Wordmark.svelte";

  /** `link` holds one to use; the rest say what came of the last try, or that there was none. */
  type SignIn = "link" | "none" | "ended" | "unreachable";

  let { data } = $props();

  /** Unknown until the browser reads its own address: what follows a `#` never reaches goodbots. */
  let signIn = $state<SignIn>();
  let isBusy = $state(false);
  let failure = $state<string>();

  let link = "";

  /** The page that sent you here. */
  let next = "/";

  const headline = $derived.by(() => {
    switch (signIn) {
      case "ended":
        return "This link no longer works";
      case "unreachable":
        return "Couldn't reach goodbots";
      case "none":
        if (data.isSignedIn) {
          return "Sign in again";
        }

        return data.hasPasskey ? "Sign in to goodbots" : "This browser isn't signed in";
      default:
        return "Sign in to goodbots";
    }
  });

  async function read() {
    const after = location.hash.slice(1);

    if (after === "" && data.isSignedIn) {
      location.replace(resolve("/"));

      return;
    }

    if (after.startsWith("next=")) {
      next = nextPage(after.slice("next=".length));
      signIn = "none";

      return;
    }

    link = after;
    signIn = link === "" ? "none" : "link";

    // Out of the address and the browser's history, where others could read it.
    if (link !== "") {
      await replaceState(resolve("/sign-in"), {});
    }
  }

  onMount(read);

  const post = (path: string, body: string) =>
    fetch(path, { method: "POST", body }).catch(() => undefined);

  /** A full load, so every page is read as the device this now is. */
  const enter = () => location.replace(next);

  /** Asked for with a press: a preview of the link, or a page that sends you here, signs no one in. */
  async function bringLink() {
    const response = await post(resolve("/sign-in/link"), link);

    if (response?.ok) {
      enter();
    } else {
      signIn = response?.status === 401 || response?.status === 400 ? "ended" : "unreachable";
    }
  }

  async function bringPasskey() {
    const asking = await post(resolve("/sign-in/passkey/start"), "");

    if (!asking?.ok) {
      failure = "Couldn't reach goodbots. Try again once it answers.";

      return;
    }

    const { answer, why } = await usePasskey(await asking.json());

    if (answer === undefined) {
      failure = why;

      return;
    }

    const response = await post(resolve("/sign-in/passkey"), JSON.stringify(answer));

    if (response?.ok) {
      enter();
    } else if (response?.status === 401) {
      failure = "goodbots doesn't know this passkey. It may have been removed there.";
    } else {
      failure = "Couldn't reach goodbots. Try again once it answers.";
    }
  }

  async function press(bring: () => Promise<void>) {
    if (isBusy) {
      return;
    }

    isBusy = true;
    failure = undefined;
    await bring();
    isBusy = false;
  }
</script>

<!-- A link opened in a tab that shows this page changes only the part after the `#`. -->
<svelte:window onhashchange={read} />

<PageTitle title={headline} />

<main class="flex min-h-svh flex-col items-center px-5 pt-10 pb-6">
  <Wordmark />
  <div role="status" class="group/page mt-[26svh] flex flex-col gap-2">
    {#if signIn !== undefined}
      <Headline>{headline}</Headline>
      <EmptyScreen {action}>
        {#if signIn === "ended" && data.isSignedIn}
          You need none here: this browser is signed in.
        {:else if signIn === "ended"}
          A link works once, for 10 minutes.
          {data.hasPasskey ? "" : "Where goodbots runs, in its folder, make another:"}
        {:else if signIn === "unreachable"}
          Try again once it answers. If your link was used by then, make another.
        {:else if signIn === "link"}
          This browser will be able to read everything in goodbots, and approve for you.
        {:else if data.hasPasskey}
          Your face, your finger or your screen lock lets you in.
        {:else}
          Where goodbots runs, in its folder, make a link and open it here:
        {/if}
      </EmptyScreen>
    {/if}
  </div>
</main>

{#snippet action()}
  {#if signIn === "link" || signIn === "unreachable"}
    {@render button(signIn === "link" ? "Sign in" : "Try again", bringLink)}
  {:else if signIn === "ended" && data.isSignedIn}
    <Button href={resolve("/")} class="max-sm:h-12">Go to Home</Button>
  {:else if data.hasPasskey}
    {@render button("Use your passkey", bringPasskey)}
    {#if failure !== undefined}
      <p class="mx-auto mt-3 max-w-88 text-sm text-balance text-destructive">{failure}</p>
    {/if}
    <p class="mt-10 mb-2 text-sm text-muted-foreground">Or, where goodbots runs, make a link:</p>
    {@render command()}
  {:else}
    {@render command()}
  {/if}
{/snippet}

{#snippet command()}
  <div class="mx-auto w-72 text-left"><CommandLine command="bun run open" /></div>
{/snippet}

{#snippet button(label: string, bring: () => Promise<void>)}
  <!-- `aria-disabled` keeps the focus, which `disabled` would drop. -->
  <Button
    class="aria-disabled:opacity-50 max-sm:h-12"
    aria-disabled={isBusy}
    onclick={() => void press(bring)}>{label}</Button
  >
{/snippet}
