<script lang="ts">
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import type { ClassValue } from "svelte/elements";
  import { stages, stageWords } from "#lib/tasks/stage-words.ts";
  import type { TaskView } from "#lib/tasks/tasks.remote.ts";

  interface Props {
    task: Pick<TaskView, "title" | "stage">;
    onmove: (stage: TaskView["stage"]) => void;
    class?: ClassValue;
  }

  let { task, onmove, class: className }: Props = $props();

  function move({ currentTarget: menu }: Event & { currentTarget: HTMLSelectElement }) {
    const stage = stages[menu.selectedIndex];

    if (stage !== undefined) {
      onmove(stage);
    }
  }
</script>

<!-- The browser's own menu, so a finger and a keyboard move a task too. -->
<span
  class={[
    "relative inline-flex items-center rounded-sm text-xs hover:text-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
    className,
  ]}
>
  <select
    aria-label="Stage of {task.title}"
    class="cursor-pointer appearance-none bg-transparent py-1 pr-4.5 pl-1.5 outline-none max-md:min-h-11"
    value={task.stage}
    onchange={move}
  >
    {#each stages as stage (stage)}<option value={stage}>{stageWords[stage]}</option>{/each}
  </select>
  <CaretDownIcon aria-hidden="true" class="pointer-events-none absolute right-0 size-3" />
</span>
