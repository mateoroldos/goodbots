<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import EditTask from "#lib/tasks/EditTask.svelte";
  import StageSelect from "#lib/tasks/StageSelect.svelte";
  import type { TaskChange, TaskView } from "#lib/tasks/tasks.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";

  interface Props {
    task: TaskView;
    /** Why the last change of it failed. */
    failure: string | undefined;
    onchange: (to: TaskChange) => void;
    /** Runs as you open its form, and as it closes. */
    onedit: (isOpen: boolean) => void;
    /** It stands in the column of its stage, so it has no box to tick, and can be dragged to another. */
    isInColumn?: boolean;
    ondragstart?: () => void;
    ondragend?: () => void;
  }

  let {
    task,
    failure,
    onchange,
    onedit,
    isInColumn = false,
    ondragstart,
    ondragend,
  }: Props = $props();

  const isDone = $derived(task.stage === "done");

  let isEditing = $state(false);

  /** Where it was before you ticked it, to go back to. */
  let before: TaskView["stage"] = "todo";

  function toggle({ currentTarget: box }: Event & { currentTarget: HTMLInputElement }) {
    if (box.checked) {
      before = task.stage;
    }

    onchange({ stage: box.checked ? "done" : before });
  }

  function edit(isOpen: boolean) {
    isEditing = isOpen;
    onedit(isOpen);
  }

  function remove() {
    onchange({ isRemoved: true });

    if (isEditing) {
      edit(false);
    }
  }
</script>

<li
  data-task={task.id}
  draggable={isInColumn && !isEditing && !task.isRemoved}
  class={["group/row flex flex-wrap items-center gap-x-3 py-2", isInColumn && "cursor-grab"]}
  {ondragstart}
  {ondragend}
>
  {#if task.isRemoved}
    <span
      class={[
        "min-w-0 flex-1 wrap-anywhere text-muted-foreground line-through",
        isInColumn ? "basis-24" : "basis-40 pl-7",
      ]}><AgentText text={task.title} /></span
    >
    <span role="status" class="text-xs text-muted-foreground">Removed</span>
    <Button
      variant="ghost"
      size="sm"
      class="-my-1 -mr-2.5 text-muted-foreground max-sm:h-11"
      aria-label="Undo, bring back: {task.title}"
      onclick={() => onchange({ isRemoved: false })}>Undo</Button
    >
  {:else if isEditing}
    <EditTask {task} onremove={remove} onclose={() => edit(false)} />
  {:else}
    <!-- With large text, what stands after its name goes under it. -->
    <div class={["flex min-w-0 flex-1 items-center gap-x-3", isInColumn ? "basis-24" : "basis-40"]}>
      {#if !isInColumn}
        <!-- The label gives a finger more than the box. -->
        <label class="-m-2.5 flex cursor-pointer p-2.5 max-sm:-m-3.5 max-sm:p-3.5">
          <input
            type="checkbox"
            aria-label="Done: {task.title}"
            class="size-4 cursor-pointer rounded-sm accent-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            checked={isDone}
            onchange={toggle}
          />
        </label>
      {/if}
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <button
          type="button"
          title="Edit"
          class={[
            "min-w-0 cursor-text rounded-sm text-left wrap-anywhere decoration-1 underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:min-h-11",
            isDone && !isInColumn && "text-muted-foreground",
          ]}
          onclick={() => edit(true)}><AgentText text={task.title} /></button
        >
        {#if task.outside}<OutsideBadge outside={task.outside} />{/if}
      </div>
    </div>
    <!-- By finger, and where it is narrow, as in a column, its form has it. -->
    {#if !isInColumn}
      <Button
        variant="ghost"
        size="sm"
        class="-my-1 hidden text-muted-foreground not-focus-visible:not-group-hover/row:opacity-0 sm:[@media(hover:hover)]:inline-flex"
        aria-label="Remove: {task.title}"
        onclick={remove}>Remove</Button
      >
    {/if}
    <!-- With a mouse it shows on the row you are on, but for one at work, which says so. -->
    <StageSelect
      {task}
      onmove={(stage) => onchange({ stage })}
      class={task.stage === "doing" && !isInColumn
        ? "text-foreground"
        : "text-muted-foreground [@media(hover:hover)]:not-focus-within:not-group-hover/row:opacity-0"}
    />
  {/if}
  {#if failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{failure}</p>
  {/if}
</li>
