<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import Dock from "#lib/page/Dock.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { listProjects } from "#lib/projects/projects.remote.ts";
  import NewThreadBox from "#lib/threads/NewThreadBox.svelte";

  /** The project you opened it from, if any. */
  const projectId = $derived(page.url.searchParams.get("projectId") ?? undefined);

  const parents = $derived(
    (await listProjects())
      .filter(({ id }) => id === projectId)
      .map(({ id, title }) => ({
        title,
        href: resolve("/projects/[projectId]", { projectId: id }),
      })),
  );
</script>

<PageTitle title="New thread" />
<PageBar title="New thread" {parents} up={resolve("/")} />

<PageColumn>
  <hgroup class="grid gap-3">
    <Headline>New thread</Headline>
    <p class="text-sm text-muted-foreground">It is saved with your first message.</p>
  </hgroup>

  <Dock>
    {#key projectId}
      <NewThreadBox {projectId} autofocus />
    {/key}
  </Dock>
</PageColumn>
