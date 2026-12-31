<script lang="ts">
  import CaretRightIcon from "phosphor-svelte/lib/CaretRightIcon";
  import type { Component, Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  interface Props {
    href: string;
    /** What stands before a row that opens a place rather than a thing you made. */
    Icon?: Component<{ class?: string; "aria-hidden"?: "true" }>;
    class?: ClassValue;
    /** What it says. What the title is in underlines with `group-hover:underline`. */
    children: Snippet;
  }

  let { href, Icon, class: className, children }: Props = $props();
</script>

<!-- A row of `Rows` that opens something, pressed anywhere. -->
<li>
  <!-- eslint-disable svelte/no-navigation-without-resolve -- whoever gives it resolves it -->
  <a
    {href}
    class={[
      "group flex rounded-sm py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11",
      Icon ? "items-center gap-3" : "items-baseline gap-x-4 gap-y-0.5 max-sm:grid",
      className,
    ]}
  >
    {#if Icon}<Icon aria-hidden="true" class="size-4 shrink-0" />{/if}
    {@render children()}
    {#if Icon}<CaretRightIcon
        aria-hidden="true"
        class="size-3 shrink-0 text-muted-foreground"
      />{/if}
  </a>
  <!-- eslint-enable svelte/no-navigation-without-resolve -->
</li>
