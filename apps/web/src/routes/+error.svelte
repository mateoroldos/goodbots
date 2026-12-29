<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";

  const { threadId, projectId } = $derived(page.params);

  /** What the address names, which may be an id no thread or project ever had. */
  const named = $derived(threadId ? "thread" : projectId ? "project" : "page");

  const message = $derived(
    page.status === 400 || page.status === 404
      ? `This ${named} doesn't exist.`
      : (page.error?.message ?? ""),
  );

  // The page you wanted opens by itself once goodbots answers. What you were writing is kept through a reload.
  $effect(() => {
    if (page.status !== 503) {
      return undefined;
    }

    const again = setInterval(async () => {
      const isBack = await fetch(resolve("/api/health"), {
        signal: AbortSignal.timeout(3000),
      }).then(
        ({ ok }) => ok,
        () => false,
      );

      if (isBack) {
        location.reload();
      }
    }, 3000);

    return () => clearInterval(again);
  });
</script>

<PageTitle title={message} />

<PageColumn>
  <Headline>{message}</Headline>
  {#if page.status === 503}
    <p>Start it if it's stopped, or check this device's connection.</p>
    <Button class="self-start max-sm:h-11" onclick={() => location.reload()}>Try again</Button>
  {:else}
    <Button href={resolve("/")} variant="outline" class="self-start max-sm:h-11">Go to Home</Button>
  {/if}
</PageColumn>
