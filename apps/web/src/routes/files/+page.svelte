<script lang="ts">
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { afterTurns } from "#lib/activity/after-activity.svelte.ts";
  import FileRow from "#lib/files/FileRow.svelte";
  import type { FileView } from "#lib/files/files.remote.ts";
  import { listFiles } from "#lib/files/files.remote.ts";
  import { showProject } from "#lib/files/show-project.ts";
  import EmptyScreen from "#lib/page/EmptyScreen.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { showMore } from "#lib/page/show-more.ts";
  import Rows from "#lib/page/Rows.svelte";

  // You can send one from another tab or a chat while you read. Before the read below, so a change while it loads counts too.
  afterTurns(() => [listFiles()]);

  const files = $derived(await listFiles());

  // Those you pressed Delete on, as they were. Each keeps its place until you leave the page, so nothing slides under the pointer.
  let kept = $state.raw<ReadonlyArray<FileView>>([]);

  const all = $derived(
    [...files, ...kept.filter(({ id }) => files.every((file) => file.id !== id))].toSorted(
      (one, other) => (one.id < other.id ? 1 : -1),
    ),
  );

  const projects = $derived(
    [...new Map(all.flatMap(({ project }) => (project ? [[project.id, project.title]] : [])))]
      .map(([id, title]) => ({ id, title }))
      .toSorted((one, other) => one.title.localeCompare(other.title)),
  );

  const project = $derived(
    projects.find(({ id }) => id === page.url.searchParams.get("projectId")),
  );

  const isShown = (file: FileView) => project === undefined || file.project?.id === project.id;

  const shown = $derived(all.filter(isShown));
  const left = $derived(files.filter(isShown).length);

  const step = 20;
  const count = $derived(page.state.shown ?? step);

  let list = $state<HTMLElement | null>(null);

  /** The button goes with the last page, so the keyboard goes on from the first file added. */
  async function showOlder() {
    await showMore(count + step);

    list?.querySelectorAll<HTMLElement>("li")[count - step]?.focus();
  }
</script>

<PageTitle title="Files" />
<PageBar title="Files" />

<PageColumn>
  <header class="flex items-start justify-between gap-x-6 gap-y-4 max-sm:flex-col">
    <Headline>
      {#if left === 0}
        No files {project ? `in ${project.title}` : "yet"}
      {:else}
        {left === 1 ? "One file" : `${left} files`}
        {project ? `in ${project.title}` : "you gave your agents"}
      {/if}
    </Headline>
    {#if projects.length > 0}
      <NativeSelect
        aria-label="Project"
        class="shrink-0 max-sm:w-full sm:mt-1 sm:max-w-50"
        value={project?.id ?? ""}
        onchange={({ currentTarget }) => void showProject(currentTarget.value)}
      >
        <NativeSelectOption value="">Every project</NativeSelectOption>
        {#each projects as { id, title } (id)}
          <NativeSelectOption value={id}>{title}</NativeSelectOption>
        {/each}
      </NativeSelect>
    {/if}
  </header>

  {#if shown.length === 0}
    <EmptyScreen
      >Add a photo, a PDF, a recording or a text file to a message, and it shows here with the
      thread you sent it in.</EmptyScreen
    >
  {:else}
    <div class="grid grid-cols-1">
      <Rows bind:ref={list} label="Files">
        {#each shown.slice(0, count) as file (file.id)}
          <FileRow
            {file}
            isDeleted={files.every(({ id }) => id !== file.id)}
            ondelete={() => (kept = [...kept.filter(({ id }) => id !== file.id), file])}
          />
        {/each}
      </Rows>
      {#if shown.length > count}
        <Button variant="outline" class="mt-3 justify-self-start" onclick={showOlder}
          >Show older</Button
        >
      {/if}
    </div>
  {/if}
</PageColumn>
