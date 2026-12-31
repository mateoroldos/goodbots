<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import type { TaskLayout } from "@goodbots/domain/project";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import { settled, tick } from "svelte";
  import { afterActivity } from "#lib/activity/after-activity.svelte.ts";
  import AddToBoard from "#lib/projects/AddToBoard.svelte";
  import BoardCard from "#lib/projects/BoardCard.svelte";
  import { attempt } from "#lib/attempt.ts";
  import TaskColumns from "#lib/tasks/TaskColumns.svelte";
  import TaskLayoutSwitch from "#lib/tasks/TaskLayoutSwitch.svelte";
  import TaskRow from "#lib/tasks/TaskRow.svelte";
  import type { TaskChange, TaskView } from "#lib/tasks/tasks.remote.ts";
  import { bringBackTask, listTasks, moveTask, removeTask } from "#lib/tasks/tasks.remote.ts";
  import WriteTask from "#lib/tasks/WriteTask.svelte";
  import Rows from "#lib/page/Rows.svelte";

  interface Props {
    projectId: string;
    layout: TaskLayout;
  }

  let { projectId, layout }: Props = $props();

  // Before the read below, so a change while it loads reads it again.
  afterActivity(() => [listTasks(projectId)]);

  // The stage that each task you added or changed here was at before, by its id: it keeps its place, in sight, until you
  // leave the page.
  let stageBefore = $state.raw<Readonly<Record<string, TaskView["stage"]>>>({});

  // The stage that each task you are renaming was at, by its id: it stays in its column until its form closes, as an agent
  // that moves it would take what you write.
  let renaming = $state.raw<Readonly<Record<string, TaskView["stage"] | undefined>>>({});

  const shown = $derived(
    (await listTasks(projectId))
      .filter(({ id, isRemoved }) => !isRemoved || id in stageBefore)
      .map((task) => ({
        task,
        // A column is a stage, so there it goes to its own at once.
        shownAt: (layout === "columns" ? renaming : stageBefore)[task.id] ?? task.stage,
      })),
  );

  const at = (stage: TaskView["stage"]) =>
    shown.flatMap(({ task, shownAt }) => (shownAt === stage ? [task] : []));

  /** How many it shows before you ask for all. */
  const most = 10;

  let isWhole = $state(false);

  // What someone is at comes first.
  const open = $derived([...at("doing"), ...at("todo")]);

  const done = $derived(
    at("done").toSorted((one, other) => (one.movedAt < other.movedAt ? 1 : -1)),
  );

  /** The first of `tasks`, and those you added or changed here. */
  const few = (tasks: ReadonlyArray<TaskView>) =>
    tasks.filter(({ id }, index) => index < most || id in stageBefore);

  const keep = ({ id, stage }: Pick<TaskView, "id" | "stage">) => {
    stageBefore = { [id]: stage, ...stageBefore };
  };

  let isAdding = $state(false);

  let part = $state<HTMLElement>();

  /** Gives the focus back to the row of `taskId`, once what you just changed shows, when what held it went. */
  async function keepFocus(taskId: string, control: string) {
    const held = document.activeElement;

    await settled();

    if (held?.isConnected === false && document.activeElement === document.body) {
      part?.querySelector<HTMLElement>(`[data-task="${taskId}"] ${control}`)?.focus();
    }
  }

  const send = (taskId: string, to: TaskChange) => {
    if ("stage" in to) {
      return moveTask({ taskId, stage: to.stage });
    }

    return to.isRemoved ? removeTask(taskId) : bringBackTask(taskId);
  };

  /** Why the last change of each failed, by its id. */
  let failures = $state.raw<Readonly<Record<string, string | undefined>>>({});

  /** The last change sent. Each waits for the one before, so what you did last is what stays. */
  let last: Promise<unknown> = Promise.resolve();

  /** Shows a change at once, and takes it back when it fails. */
  async function change(task: TaskView, to: TaskChange) {
    const { id } = task;
    const shownAs = "stage" in to ? { ...to, movedAt: new Date().toISOString() } : to;
    const control = "stage" in to ? "select" : "button";

    keep(task);
    failures = { ...failures, [id]: undefined };

    const release = listTasks(projectId).withOverride((tasks) =>
      tasks.map((one) => (one.id === id ? { ...one, ...shownAs } : one)),
    );

    void keepFocus(id, control);

    const sent = last.then(() => attempt(() => send(id, to), "Try again"));

    last = sent;

    // Before the others are read: one can fail meanwhile too.
    const why = await sent;

    failures = { ...failures, [id]: why };
    release();
    void keepFocus(id, control);
  }

  function edit(task: TaskView, isOpen: boolean) {
    keep(task);
    renaming = { ...renaming, [task.id]: isOpen ? task.stage : undefined };

    if (!isOpen) {
      void keepFocus(task.id, "button");
    }
  }

  /** The form goes with the focus, so it returns to what opened it. */
  async function close() {
    isAdding = false;
    await tick();
    part?.querySelector<HTMLElement>("[data-add]")?.focus();
  }
</script>

{#snippet rows(tasks: ReadonlyArray<TaskView>)}
  <Rows>
    {#each tasks as task (task.id)}
      <TaskRow
        {task}
        failure={failures[task.id]}
        onchange={(to) => void change(task, to)}
        onedit={(isOpen) => edit(task, isOpen)}
      />
    {/each}
  </Rows>
{/snippet}

{#snippet add()}
  {#if isAdding}
    <WriteTask {projectId} onadd={(id) => keep({ id, stage: "todo" })} onclose={close} />
  {:else}
    <AddToBoard onclick={() => (isAdding = true)}>Add a task</AddToBoard>
  {/if}
{/snippet}

{#snippet layouts()}
  <TaskLayoutSwitch {projectId} {layout} />
{/snippet}

<!-- With none, only the line that adds one is there. -->
<div bind:this={part}>
  {#if shown.length === 0 && !isAdding}
    {@render add()}
  {:else}
    <BoardCard title="Tasks" aside={layouts} isBare={layout === "columns"}>
      {#if layout === "columns"}
        <TaskColumns
          tasks={[...at("todo"), ...at("doing"), ...done]}
          stageOf={(task) => renaming[task.id] ?? task.stage}
          {few}
          {failures}
          onchange={(task, to) => void change(task, to)}
          onedit={edit}
          bind:isWhole
          {add}
        />
      {:else}
        {@render rows(isWhole ? open : few(open))}
        {#if few(open).length < open.length}
          <Button
            variant="ghost"
            size="sm"
            class="-ml-2.5 justify-self-start text-muted-foreground"
            onclick={() => (isWhole = !isWhole)}
            >{isWhole ? "Show less" : `Show all ${open.length}`}</Button
          >
        {/if}
        {@render add()}
        {#if done.length > 0}
          <details class="group/done">
            <summary
              class="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm py-1.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11 [&::-webkit-details-marker]:hidden"
              ><span class="tabular-nums"
                >{done.filter(({ isRemoved }) => !isRemoved).length} done</span
              ><CaretDownIcon
                aria-hidden="true"
                class="size-3 shrink-0 group-open/done:rotate-180"
              /></summary
            >
            {@render rows(done)}
          </details>
        {/if}
      {/if}
    </BoardCard>
  {/if}
</div>
