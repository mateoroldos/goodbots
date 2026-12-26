<script lang="ts">
  import { Predicate } from "effect";
  import { tick } from "svelte";
  import CheckModel from "#lib/models/CheckModel.svelte";
  import ChooseProvider from "#lib/models/ChooseProvider.svelte";
  import CommandLine from "#lib/models/CommandLine.svelte";
  import type { ConnectedProvider } from "#lib/models/connected-provider.ts";
  import KeyForm from "#lib/models/KeyForm.svelte";
  import ModelAnswer from "#lib/models/ModelAnswer.svelte";
  import {
    checkModel,
    chooseProvider,
    connectKey,
    installModel,
  } from "#lib/models/models.remote.ts";

  interface Props {
    /** Tells this one's forms from those on another page. */
    id: string;
    /** The page's main button, unless something else is by now. */
    variant?: "default" | "outline";
    /** Whether it only has the ways to connect one, also once a model answered: the page has the check. */
    hasOnlyWays?: boolean;
    /** Runs once a model your agents think with answered. */
    onanswered: (answer: { readonly who: string; readonly said: string }) => void | Promise<void>;
  }

  let { id, variant = "default", hasOnlyWays = false, onanswered }: Props = $props();

  const uid = $props.id();

  const model = $derived(await installModel());
  const answered = $derived(Predicate.isTagged(model.check, "Answered"));

  /** One that answered, while your agents still think with another. */
  let spare = $state<ConnectedProvider>();
  let choosing = $state<HTMLElement>();

  /** The page lists it above, with the button that has your agents think with it. */
  const saved = $derived(hasOnlyWays ? spare : undefined);

  /** Says no more of the key you gave last, once something else changed. */
  export function forget() {
    spare = undefined;
  }

  async function connected(provider: ConnectedProvider) {
    spare = provider.isChosen ? undefined : provider;

    // The key's form goes, and the focus with it: the button says what is next, and what came of the key.
    if (spare) {
      await tick();
      choosing?.querySelector("button")?.focus();
    }

    if (provider.isChosen) {
      await onanswered(provider);
    }
  }
</script>

<!-- How to give your agents a model: each way proves it answers. -->
<div class="grid grid-cols-1 gap-5 text-sm leading-normal">
  {#if spare && !hasOnlyWays}
    <div bind:this={choosing} class="grid grid-cols-1 gap-3">
      <div id="{uid}-spare">
        <ModelAnswer {...spare} />
        <p class="mt-1 wrap-anywhere">
          {spare.refused ?? `Its key is saved, but your agents think with ${model.name}.`}
        </p>
      </div>
      <ChooseProvider
        form={chooseProvider.for(id)}
        provider={spare.provider}
        describedby="{uid}-spare"
        onconnected={connected}>Use {spare.who}</ChooseProvider
      >
    </div>
  {:else}
    {#if model.isSetUp && !hasOnlyWays}
      <CheckModel form={checkModel.for(id)} {variant} {onanswered} />
    {/if}

    <div role="status" class="empty:hidden">
      {#if saved}
        <ModelAnswer {...saved} />
        <p class="mt-1 wrap-anywhere">{saved.refused ?? "It is ready for your agents."}</p>
      {/if}
    </div>

    {#if !answered || hasOnlyWays}
      <KeyForm
        form={connectKey.for(id)}
        variant={model.isSetUp ? "outline" : variant}
        onconnected={connected}
      />

      <details>
        <summary
          class="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
          >Use a ChatGPT plan instead</summary
        >
        <div class="mt-3 grid grid-cols-1 gap-3">
          <div class="grid grid-cols-1 gap-1.5">
            <p>On the computer goodbots runs on, in its folder, run</p>
            <CommandLine command="bun run login:chatgpt" />
            <p class="text-muted-foreground">
              It gives you a code to enter at OpenAI, on any device. Once it says “Signed in.”:
            </p>
          </div>
          <ChooseProvider
            form={chooseProvider.for(`${id}-chatgpt`)}
            provider="chatgpt"
            onconnected={connected}>Use ChatGPT</ChooseProvider
          >
        </div>
      </details>
    {/if}
  {/if}
</div>
