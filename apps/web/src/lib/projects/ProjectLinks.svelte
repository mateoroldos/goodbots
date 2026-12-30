<script lang="ts">
  import { tick } from "svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import LinkRow from "#lib/links/LinkRow.svelte";
  import { listLinks } from "#lib/links/links.remote.ts";
  import WriteLink from "#lib/links/WriteLink.svelte";
  import AddToBoard from "#lib/projects/AddToBoard.svelte";
  import BoardCard from "#lib/projects/BoardCard.svelte";

  let { projectId }: { projectId: string } = $props();

  // Before the read below, so a change while it loads reads it again.
  afterActivity(() => [listLinks(projectId)]);

  // Those you removed or brought back here. Each keeps its place until you leave the page.
  let pressed = $state.raw<ReadonlyArray<string>>([]);

  const links = $derived(
    (await listLinks(projectId)).filter(({ id, isRemoved }) => !isRemoved || pressed.includes(id)),
  );

  let isAdding = $state(false);

  let part = $state<HTMLElement>();

  // The card stands before a first link shows in it, so what has the focus isn't drawn again.
  let isAdded = $state(false);

  /** The form goes with the focus, so it returns to what opened it. */
  async function close() {
    isAdding = false;
    await tick();
    part?.querySelector<HTMLElement>("[data-add]")?.focus();
  }
</script>

{#snippet add()}
  <AddToBoard onclick={() => (isAdding = true)}>Add a link</AddToBoard>
{/snippet}

<!-- With none, only the line that adds one is there. -->
<div bind:this={part}>
  {#if links.length > 0 || isAdding || isAdded}
    <BoardCard title="Links">
      <ul class="grid gap-x-8 text-sm sm:grid-cols-2">
        {#each links as link (link.id)}
          <LinkRow {link} onpress={() => (pressed = [...pressed, link.id])} />
        {/each}
      </ul>
      {#if isAdding}
        <WriteLink {projectId} onadd={() => (isAdded = true)} onclose={close} />
      {:else}
        {@render add()}
      {/if}
    </BoardCard>
  {:else}
    {@render add()}
  {/if}
</div>
