<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import type { Snippet } from "svelte";

  interface Props {
    number: number;
    title: string;
    state: "done" | "current" | "later";
    children?: Snippet;
  }

  let { number, title, state, children }: Props = $props();
</script>

<li
  aria-current={state === "current" ? "step" : undefined}
  class="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3"
>
  <span
    aria-hidden="true"
    class={[
      "grid size-5 place-items-center rounded-full text-xs tabular-nums",
      state === "done" && "text-success",
      state === "current" && "border border-foreground",
      state === "later" && "border text-muted-foreground",
    ]}
  >
    {#if state === "done"}<CheckIcon class="size-4" />{:else}{number}{/if}
  </span>
  <h2 class={["text-sm leading-5", state === "current" ? "font-medium" : "text-muted-foreground"]}>
    {title}{#if state === "done"}<span class="sr-only">, done</span>{/if}
  </h2>
  {#if children}
    <div class="col-start-2 pt-2">{@render children()}</div>
  {/if}
</li>
