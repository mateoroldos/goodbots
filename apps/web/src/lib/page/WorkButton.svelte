<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import type { ButtonProps } from "@goodbots/ui/ui/button";
  import { late } from "#lib/late.svelte.ts";
  import Working from "#lib/page/Working.svelte";

  type Props = ButtonProps & {
    /** Whether what you pressed it for is under way. */
    isWorking?: boolean;
    /** Whether it waits for something else that is. */
    isBlocked?: boolean;
    /** Whether words beside it say that it works. */
    isSaid?: boolean;
  };

  let {
    isWorking = false,
    isBlocked = false,
    isSaid = false,
    ref = $bindable(null),
    class: className,
    children,
    ...rest
  }: Props = $props();

  const isBusy = $derived(isWorking || isBlocked);
  const isSlow = late(() => isWorking);
</script>

<!-- Any button for what takes a while. Its label dims at once, and it takes no second press; `disabled` would drop the focus a failed
     try needs. The spinner covers its label, which keeps its width and its name. -->
<Button
  {...rest}
  bind:ref
  class={["relative", className]}
  aria-disabled={isBusy}
  aria-busy={isWorking}
  onclickcapture={(event: MouseEvent) => {
    if (isBusy) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }}
>
  <span
    class={[
      "inline-flex max-w-full min-w-0 items-center gap-[inherit]",
      isSlow.current ? "opacity-0" : isBusy && "opacity-50",
    ]}
  >
    {@render children?.()}
  </span>
  {#if isSlow.current}<Working class="absolute inset-0 m-auto" />{/if}
</Button>
<span role="status" class="sr-only">{isSlow.current && !isSaid ? "Working" : ""}</span>
