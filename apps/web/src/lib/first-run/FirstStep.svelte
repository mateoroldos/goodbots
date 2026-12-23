<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import type { Snippet } from "svelte";

  interface Props {
    number: number;
    title: string;
    state: "done" | "open" | "later";
    /** What stands for it once it is done, in place of a check mark. */
    mark?: Snippet | undefined;
  }

  let { number, title, state, mark }: Props = $props();
</script>

<li
  aria-current={state === "open" ? "step" : undefined}
  class={[
    "flex items-center gap-2",
    // A long name gives way to where you are and what is left.
    state === "done" ? "min-w-0" : "shrink-0",
    state === "open" ? "font-medium" : "text-muted-foreground",
  ]}
>
  {#if state === "done" && mark}
    {@render mark()}
  {:else}
    <span
      class={[
        "grid size-5.5 shrink-0 place-items-center rounded-full text-xs font-medium",
        state === "open" && "bg-primary text-primary-foreground",
        state === "done" && "bg-success/15 text-success",
        state === "later" && "border",
      ]}
    >
      {#if state === "done"}<CheckIcon aria-hidden="true" class="size-3" />{:else}{number}{/if}
    </span>
  {/if}
  {#if state === "done"}<span class="sr-only">Done:</span>{/if}
  <span class="truncate">{title}</span>
</li>
