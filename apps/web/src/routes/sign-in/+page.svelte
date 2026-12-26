<script lang="ts">
  import { onMount } from "svelte";
  import { replaceState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { Button } from "@goodbots/ui/ui/button";
  import CommandLine from "#lib/models/CommandLine.svelte";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import Wordmark from "#lib/sidebar/Wordmark.svelte";

  type SignIn = "asking" | "signing-in" | "ended" | "unreachable" | "none";

  /** Unknown until the browser reads its own address: what follows a `#` never reaches goodbots. */
  let signIn = $state<SignIn>();

  let link = "";

  const headline = $derived.by(() => {
    switch (signIn) {
      case "asking":
      case "signing-in":
        return "Sign in to goodbots";
      case "ended":
        return "This link no longer works";
      case "unreachable":
        return "Couldn't reach goodbots";
      default:
        return "This browser isn't signed in";
    }
  });

  async function read() {
    link = location.hash.slice(1);
    signIn = link === "" ? "none" : "asking";

    // Out of the address and the browser's history, where others could read it.
    if (link !== "") {
      await replaceState(resolve("/sign-in"), {});
    }
  }

  onMount(read);

  /** Asked for with a press: a preview of the link, or a page that sends you here, signs no one in. */
  async function bring() {
    signIn = "signing-in";

    const response = await fetch(resolve("/sign-in/link"), { method: "POST", body: link }).catch(
      () => undefined,
    );

    if (response?.ok) {
      // A full load, so every page is read as the device this now is.
      location.replace(resolve("/"));
    } else {
      signIn = response?.status === 401 || response?.status === 400 ? "ended" : "unreachable";
    }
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
      <EmptyScreen action={signIn === "ended" || signIn === "none" ? command : button}>
        {#if signIn === "ended"}
          A link works once, for 10 minutes. Where goodbots runs, in its folder, make another:
        {:else if signIn === "none"}
          Where goodbots runs, in its folder, make a link and open it here:
        {:else if signIn === "unreachable"}
          Try again once it answers. If your link was used by then, make another.
        {:else}
          This browser will be able to read everything in goodbots, and approve for you.
        {/if}
      </EmptyScreen>
    {/if}
  </div>
</main>

{#snippet command()}
  <div class="mx-auto w-72 text-left"><CommandLine command="bun run open" /></div>
{/snippet}

{#snippet button()}
  <!-- `aria-disabled` keeps the focus, which `disabled` would drop. -->
  <Button
    class="aria-disabled:opacity-50 max-sm:h-12"
    aria-disabled={signIn === "signing-in"}
    onclick={() => {
      if (signIn !== "signing-in") {
        void bring();
      }
    }}>{signIn === "unreachable" ? "Try again" : "Sign in"}</Button
  >
{/snippet}
