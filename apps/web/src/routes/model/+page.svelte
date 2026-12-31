<script lang="ts">
  import { Predicate } from "effect";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import CheckModel from "#lib/models/CheckModel.svelte";
  import ConnectModel from "#lib/models/ConnectModel.svelte";
  import ModelAnswer from "#lib/models/ModelAnswer.svelte";
  import { checkModel, installModel, listProviders } from "#lib/models/models.remote.ts";
  import ProviderRow from "#lib/models/ProviderRow.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageSection from "#lib/page/PageSection.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import SettingsNav from "#lib/settings/SettingsNav.svelte";
  import Rows from "#lib/page/Rows.svelte";

  // A key can be saved from a thread or another tab.
  afterActivity(() => [installModel(), listProviders()]);

  const model = $derived(await installModel());
  const providers = $derived(await listProviders());

  let headline = $state<HTMLElement>();
  let ways = $state<ConnectModel>();

  function changed() {
    ways?.forget();
    headline?.focus();
  }
</script>

<PageTitle title="Model" />
<SettingsNav title="Model" />

<PageColumn>
  <header class="grid grid-cols-1 gap-2">
    <Headline bind:ref={headline}>
      {#if !model.isSetUp}
        {model.isChosen
          ? `Your agents can’t think with ${model.name} yet`
          : "Your agents have no model yet"}
      {:else if Predicate.isTagged(model.check, "Unanswered")}
        {model.name} didn’t answer
      {:else}
        Your agents think with {model.name}
      {/if}
    </Headline>
    <div role="status" class="empty:hidden">
      {#if Predicate.isTagged(model.check, "Answered")}<ModelAnswer {...model.check} />{/if}
    </div>
    {#if model.isSetUp}
      <div class="mt-2 text-sm"><CheckModel form={checkModel.for("page")} variant="outline" /></div>
    {/if}
  </header>

  {#if providers.length > 0}
    <section class="grid grid-cols-1 gap-3">
      <Rows label="Providers">
        {#each providers as provider (provider.provider)}
          <ProviderRow {provider} onchanged={changed} />
        {/each}
      </Rows>
      <p class="max-w-prose text-sm text-muted-foreground">
        An agent whose file names a model thinks with that one.
      </p>
    </section>
  {/if}

  <PageSection title={providers.length > 0 ? "Add or replace a key" : "Connect one"}>
    <div class="mt-2 max-w-prose">
      <ConnectModel bind:this={ways} id="page" hasOnlyWays onanswered={() => headline?.focus()} />
    </div>
  </PageSection>
</PageColumn>
