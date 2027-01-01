<script lang="ts">
  import { cn } from "@goodbots/ui/utils.js";
  import CaretDownIcon from "phosphor-svelte/lib/CaretDownIcon";
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  interface Props {
    /** The words that open it. */
    title: Snippet;
    /** What else of the line opens it, under those words. */
    under?: Snippet | undefined;
    /** Whether it starts open. */
    open?: boolean;
    /** Runs once it opened. */
    onopen?: () => void;
    /** What you press, for the focus to come back to. */
    ref?: HTMLElement | undefined;
    class?: ClassValue;
    children: Snippet;
  }

  let {
    title,
    under,
    open = false,
    onopen,
    ref = $bindable(),
    class: className,
    children,
  }: Props = $props();
</script>

<!-- What most readings can do without, behind a line that says what it is. -->
<details {open} class="w-full" ontoggle={(event) => event.currentTarget.open && onopen?.()}>
  <summary
    bind:this={ref}
    class={cn(
      "w-fit cursor-pointer list-none rounded-sm py-0.5 text-sm wrap-anywhere text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:py-3 [&::-webkit-details-marker]:hidden",
      className,
    )}
  >
    {@render title()}&nbsp;<CaretDownIcon
      aria-hidden="true"
      class="inline size-3 [[open]>summary>&]:rotate-180"
    />
    {@render under?.()}
  </summary>
  {@render children()}
</details>
