<script lang="ts">
  import { Predicate } from "effect";
  import type { ComponentProps } from "svelte";
  import CheckModel from "#lib/models/CheckModel.svelte";
  import ConnectWay from "#lib/models/ConnectWay.svelte";
  import { installModel } from "#lib/models/models.remote.ts";

  let check: ComponentProps<typeof CheckModel> = $props();

  const model = $derived(await installModel());

  /** None once a check was answered: what is left is to check again. */
  const ways = $derived(Predicate.isTagged(model.check, "Answered") ? [] : model.ways);
</script>

<!-- How to give your agents a model, and the button that proves it answers. -->
<div class="grid grid-cols-1 gap-5 text-sm leading-normal">
  {#if ways[0]}
    <ConnectWay way={ways[0]} />
  {:else if model.ways.length === 0}
    <p class="wrap-anywhere">
      goodbots.yaml names {model.name}, whose provider goodbots doesn’t know. Write it as
      provider/model, with provider anthropic, openrouter, openai or chatgpt.
    </p>
  {/if}

  {#each ways.slice(1) as way (way.command)}
    <details>
      <summary
        class="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-3"
        >Use {way.takes} instead</summary
      >
      <div class="mt-3"><ConnectWay {way} /></div>
    </details>
  {/each}

  <CheckModel {...check} />
</div>
