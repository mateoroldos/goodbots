<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import SquaresFourIcon from "phosphor-svelte/lib/SquaresFourIcon";
  import type { LinkView } from "#lib/links/links.remote.ts";
  import { bringBackLink, listLinks, removeLink } from "#lib/links/links.remote.ts";
  import OpenLink from "#lib/links/OpenLink.svelte";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import BoardChangeRow from "#lib/projects/BoardChangeRow.svelte";
  import { changedWords, undoneWords } from "#lib/tasks/stage-words.ts";
  import type { TaskView } from "#lib/tasks/tasks.remote.ts";
  import { listTasks, undoTask } from "#lib/tasks/tasks.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { conversation } from "#lib/threads/threads.remote.ts";

  /** The turn that changed them, in its thread. */
  let { threadId, turnId }: { threadId: string; turnId: string } = $props();

  /** How many it shows before you ask for all. */
  const most = 5;

  const { project } = $derived(await conversation(threadId));

  const [tasks, links] = $derived(
    project ? await Promise.all([listTasks(project.id), listLinks(project.id)]) : [[], []],
  );

  /** Those you undo, as the turn left them, and what that came to: each keeps its row, to say so, until you leave the page. */
  const undoing = <Item extends TaskView | LinkView>() => {
    let items = $state.raw<ReadonlyArray<{ readonly item: Item; readonly undone: string }>>([]);

    return {
      get items() {
        return items;
      },
      undo: async (item: Item, undo: () => Promise<string>) => {
        const others = items.filter((one) => one.item.id !== item.id);

        // Before the answer, as the turn's own row can go first.
        items = [...others, { item, undone: "Undone" }];

        try {
          const undone = await undo();

          items = items.map((one) => (one.item === item ? { item, undone } : one));
        } catch (error) {
          items = items.filter((one) => one.item !== item);

          throw error;
        }
      },
    };
  };

  const undoneTasks = undoing<TaskView>();
  const undoneLinks = undoing<LinkView>();

  let isWhole = $state(false);

  /** Those the turn changed, as it left them, and what undoing it came to. */
  const changedHere = <Item extends TaskView | LinkView>(
    items: ReadonlyArray<Item>,
    undoneHere: ReadonlyArray<{ readonly item: Item; readonly undone: string }>,
    turnOf: (item: Item) => string | undefined,
  ) =>
    items.flatMap<{ readonly item: Item; readonly undone: string | undefined }>((item) => {
      if (turnOf(item) === turnId) {
        return [{ item, undone: undefined }];
      }

      return undoneHere.filter((one) => one.item.id === item.id);
    });

  const taskRows = $derived(changedHere(tasks, undoneTasks.items, ({ undo }) => undo?.turnId));
  const linkRows = $derived(changedHere(links, undoneLinks.items, ({ changedIn }) => changedIn));
  const count = $derived(taskRows.length + linkRows.length);

  const shownTasks = $derived(isWhole ? taskRows : taskRows.slice(0, most));
  const shownLinks = $derived(isWhole ? linkRows : linkRows.slice(0, most - shownTasks.length));
</script>

<!-- Where it happened, so what an agent put on the Board or took off shows at once, and takes one press to undo. -->
{#if count > 0}
  <section class="grid grid-cols-1 gap-1 rounded-xl border px-4 py-3 shadow-xs">
    <h2 class="flex items-center gap-2 pb-1 text-xs font-medium text-muted-foreground">
      <SquaresFourIcon aria-hidden="true" class="size-4" />On the Board
    </h2>
    <ul>
      {#each shownTasks as { item: task, undone } (task.id)}
        {@const from = task.undo?.to}
        <BoardChangeRow
          did={changedWords(task)}
          title={task.title}
          {undone}
          undo={() =>
            undoneTasks.undo(task, async () =>
              undoneWords(await undoTask({ taskId: task.id, turnId })),
            )}
        >
          <span class="min-w-0 font-medium wrap-anywhere"><AgentText text={task.title} /></span>
          {#if from && from.title !== task.title}<span
              class="min-w-0 text-xs wrap-anywhere text-muted-foreground"
              >was <AgentText text={from.title} /></span
            >{/if}
          {#if task.outside}<OutsideBadge outside={task.outside} />{/if}
        </BoardChangeRow>
      {/each}
      {#each shownLinks as { item: link, undone } (link.id)}
        <BoardChangeRow
          did={link.isRemoved ? "Link removed" : "Link added"}
          title={link.title}
          {undone}
          undo={() =>
            undoneLinks.undo(link, async () => {
              await (link.isRemoved ? bringBackLink : removeLink)(link.id);

              return "Undone";
            })}
        >
          <OpenLink {link} />
          {#if link.outside}<OutsideBadge outside={link.outside} />{/if}
        </BoardChangeRow>
      {/each}
    </ul>
    {#if count > most}
      <Button
        variant="ghost"
        size="sm"
        class="-ml-2.5 justify-self-start text-muted-foreground max-sm:h-11"
        onclick={() => (isWhole = !isWhole)}>{isWhole ? "Show less" : `Show all ${count}`}</Button
      >
    {/if}
  </section>
{/if}
