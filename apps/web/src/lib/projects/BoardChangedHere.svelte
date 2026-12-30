<script lang="ts">
  import SquaresFourIcon from "phosphor-svelte/lib/SquaresFourIcon";
  import type { LinkView } from "#lib/links/links.remote.ts";
  import { bringBackLink, listLinks, removeLink } from "#lib/links/links.remote.ts";
  import OpenLink from "#lib/links/OpenLink.svelte";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import BoardChangeRow from "#lib/projects/BoardChangeRow.svelte";
  import { conversation } from "#lib/threads/threads.remote.ts";

  /** The turn that changed them, in its thread. */
  let { threadId, turnId }: { threadId: string; turnId: string } = $props();

  const { project } = $derived(await conversation(threadId));

  const links = $derived(project ? await listLinks(project.id) : []);

  /** Those you undo, as the turn left them: each keeps its row, to say so, until you leave the page. */
  let undone = $state.raw<ReadonlyArray<LinkView>>([]);

  async function undo(link: LinkView) {
    undone = [...undone.filter(({ id }) => id !== link.id), link];

    try {
      await (link.isRemoved ? bringBackLink : removeLink)(link.id);
    } catch (error) {
      undone = undone.filter((one) => one !== link);

      throw error;
    }
  }

  /** Those the turn changed, as it left them, and whether that is undone. */
  const rows = $derived(
    links.flatMap((link) => {
      if (link.changedIn === turnId) {
        return [{ link, isUndone: false }];
      }

      const before = undone.find(({ id }) => id === link.id);

      return before ? [{ link: before, isUndone: true }] : [];
    }),
  );
</script>

<!-- Where it happened, so what an agent put on the Board or took off shows at once, and takes one press to undo. -->
{#if rows.length > 0}
  <section class="grid grid-cols-1 gap-1 rounded-xl border px-4 py-3 shadow-xs">
    <h2 class="flex items-center gap-2 pb-1 text-xs font-medium text-muted-foreground">
      <SquaresFourIcon aria-hidden="true" class="size-4" />On the Board
    </h2>
    <ul>
      {#each rows as { link, isUndone } (link.id)}
        <BoardChangeRow
          did={link.isRemoved ? "Link removed" : "Link added"}
          title={link.title}
          {isUndone}
          undo={() => undo(link)}
        >
          <OpenLink {link} />
          {#if link.outside}<OutsideBadge outside={link.outside} />{/if}
        </BoardChangeRow>
      {/each}
    </ul>
  </section>
{/if}
