<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import type { Snippet } from "svelte";
  import { stages, stageWords } from "#lib/tasks/stage-words.ts";
  import TaskRow from "#lib/tasks/TaskRow.svelte";
  import type { TaskChange, TaskView } from "#lib/tasks/tasks.remote.ts";
  import Rows from "#lib/page/Rows.svelte";

  interface Props {
    /** The last done first among those done. */
    tasks: ReadonlyArray<TaskView>;
    /** The stage whose column it stands in. */
    stageOf: (task: TaskView) => TaskView["stage"];
    /** Those of a column it shows before you ask for all. */
    few: (tasks: ReadonlyArray<TaskView>) => ReadonlyArray<TaskView>;
    /** Whether you did. */
    isWhole: boolean;
    /** Why the last change of each failed, by its id. */
    failures: Readonly<Record<string, string | undefined>>;
    onchange: (task: TaskView, to: TaskChange) => void;
    onedit: (task: TaskView, isOpen: boolean) => void;
    /** What adds one, at the foot of those to do. */
    add: Snippet;
  }

  let {
    tasks,
    stageOf,
    few,
    isWhole = $bindable(),
    failures,
    onchange,
    onedit,
    add,
  }: Props = $props();

  const columns = $derived(
    stages.map((stage) => {
      const all = tasks.filter((task) => stageOf(task) === stage);
      const first = few(all);

      return {
        stage,
        all,
        shown: isWhole ? all : first,
        isLong: first.length < all.length,
        count: all.filter(({ isRemoved }) => !isRemoved).length,
      };
    }),
  );

  /** The task you drag, and the column it is over. */
  let dragged = $state.raw<TaskView>();
  let over = $state<TaskView["stage"]>();

  function drop(event: DragEvent) {
    event.preventDefault();

    if (dragged !== undefined && over !== undefined && dragged.stage !== over) {
      onchange(dragged, { stage: over });
    }
  }
</script>

<!-- As tall as the tallest, so each takes a task wherever you drop it. -->
<div class="grid gap-4 sm:grid-cols-3">
  {#each columns as { stage, all, shown, isLong, count } (stage)}
    <section
      aria-label={stageWords[stage]}
      class={[
        "grid min-h-24 grid-cols-1 content-start gap-1 rounded-xl border bg-card px-5 pt-3 pb-2 shadow-xs",
        over === stage && dragged?.stage !== stage && "border-ring ring-3 ring-ring/50",
      ]}
      ondragover={(event) => {
        if (dragged !== undefined) {
          event.preventDefault();
          over = stage;
        }
      }}
      ondrop={drop}
    >
      <h3 class="flex items-baseline justify-between text-sm font-medium">
        {stageWords[stage]}
        <span class="text-xs font-normal text-muted-foreground tabular-nums">{count}</span>
      </h3>
      <Rows>
        {#each shown as task (task.id)}
          <TaskRow
            {task}
            isInColumn
            failure={failures[task.id]}
            onchange={(to) => onchange(task, to)}
            onedit={(isOpen) => onedit(task, isOpen)}
            ondragstart={() => (dragged = task)}
            ondragend={() => {
              dragged = undefined;
              over = undefined;
            }}
          />
        {/each}
      </Rows>
      {#if isLong}
        <Button
          variant="ghost"
          size="sm"
          class="-ml-2.5 justify-self-start text-muted-foreground"
          onclick={() => (isWhole = !isWhole)}
          >{isWhole ? "Show less" : `Show all ${all.length}`}</Button
        >
      {/if}
      {#if stage === "todo"}{@render add()}{/if}
    </section>
  {/each}
</div>
