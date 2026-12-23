<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";

  const { threadId, projectId, place } = $derived(page.params);

  /** What the address names, which may be an id no thread or project ever had. */
  const named = $derived(threadId ? "thread" : (projectId ?? place) ? "project" : "page");

  const isMissing = $derived(page.status === 400 || page.status === 404);
</script>

<PageColumn>
  <Headline>{isMissing ? `This ${named} doesn't exist.` : page.error?.message}</Headline>
  <Button href={resolve("/")} variant="outline" class="self-start max-sm:h-11">Go to Home</Button>
</PageColumn>
