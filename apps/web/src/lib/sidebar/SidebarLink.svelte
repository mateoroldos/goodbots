<script lang="ts">
  import type { Snippet } from "svelte";
  import { navigating, page } from "$app/state";
  import { SidebarMenuButton, SidebarMenuItem } from "@goodbots/ui/ui/sidebar";

  interface Props {
    href: string;
    /** The pages it stands for, when it is more than one. */
    pages?: ReadonlyArray<string>;
    /** You are on it, or on a page it holds. */
    isActive?: boolean;
    /** How many things need you there. */
    waiting?: number;
    children: Snippet;
    /** What its right edge says. */
    end?: Snippet;
  }

  let { href, pages = [href], isActive = false, waiting = 0, children, end }: Props = $props();

  /** Whether you go there now: the page you leave stays until it is read. */
  const isNext = $derived.by(() => {
    const path = navigating.to?.url.pathname;

    return pages.some(
      (address) => path === address || (isActive && path?.startsWith(`${address}/`) === true),
    );
  });

  const isShown = $derived(navigating.to === null ? isActive : isNext);
</script>

<!-- One height for every row, tall enough for a thumb on a phone. -->
<SidebarMenuItem>
  <SidebarMenuButton
    isActive={isShown}
    class="text-muted-foreground max-md:h-11 data-active:text-sidebar-foreground"
  >
    {#snippet child({ props })}
      <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved by who renders it -->
      <a
        {href}
        aria-current={isActive ? (page.url.pathname === href ? "page" : "true") : undefined}
        {...props}
      >
        <span class="flex min-w-0 flex-1 items-center gap-2">{@render children()}</span>
        {@render end?.()}
        {#if waiting > 0}
          <span class="text-xs font-semibold text-brand tabular-nums"
            >{waiting}<span class="sr-only">&nbsp;waiting</span></span
          >
        {/if}
      </a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {/snippet}
  </SidebarMenuButton>
</SidebarMenuItem>
