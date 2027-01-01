<script lang="ts">
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import DotsThreeCircleIcon from "phosphor-svelte/lib/DotsThreeCircleIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import HouseIcon from "phosphor-svelte/lib/HouseIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import TrayIcon from "phosphor-svelte/lib/TrayIcon";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { newThreadHref } from "#lib/sidebar/new-thread.ts";
  import { listThreads } from "#lib/threads/threads.remote.ts";

  const waiting = $derived((await waitingOnYou()).length);
  const threads = $derived(await listThreads());

  const home = { title: "Home", href: resolve("/"), Icon: HouseIcon };
  const needsYou = { title: "Needs you", href: resolve("/needs-you"), Icon: TrayIcon };
  const projects = { title: "Projects", href: resolve("/projects"), Icon: FolderIcon };
  const more = { title: "More", href: resolve("/more"), Icon: DotsThreeCircleIcon };

  /** The place a page is in: what the others don't list, More does. A thread and a project are in none. */
  const placeOf = (path: string) =>
    [home, needsYou, projects].find(({ href }) => href === path) ??
    (/^\/(threads|projects)\//.test(path) ? undefined : more);

  // Where you go shows at once, while the page you leave stays until it is read. One in no place leaves the mark where
  // it is.
  const current = $derived(
    (navigating.to && placeOf(navigating.to.url.pathname)) ??
      (page.error === null ? placeOf(page.url.pathname) : undefined),
  );
</script>

<!-- Below a tablet's width there is no sidebar: these stay at the foot of the screen, by your thumb. A page with a box to
     write in there has a way back instead. -->
<nav
  aria-label="Main"
  data-bar
  class="sticky bottom-0 z-20 mt-auto bg-background px-2 pt-1 pb-foot-2 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-full after:h-6 after:bg-linear-to-t after:from-background after:to-transparent group-has-data-foot/main:hidden max-sm:group-has-data-dock/main:hidden md:hidden"
>
  <ul class="@container grid grid-cols-5 items-center">
    {@render place(home)}
    {@render place(needsYou, waiting)}
    <li class="grid place-items-center">
      <!-- eslint-disable svelte/no-navigation-without-resolve -- `newThreadHref` resolves it -->
      <a
        href={newThreadHref(page, threads)}
        aria-label="New thread"
        class="grid aspect-square w-full max-w-11 place-items-center rounded-full bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        ><PlusIcon aria-hidden="true" class="size-5" /></a
      >
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    </li>
    {@render place(projects)}
    {@render place(more)}
  </ul>
</nav>

{#snippet place(at: typeof home, count = 0)}
  {@const { title, href, Icon } = at}
  <li>
    <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
    <a
      {href}
      aria-current={page.url.pathname === href ? "page" : current === at ? "true" : undefined}
      class={[
        "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-center text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        current === at ? "font-medium" : "text-muted-foreground",
      ]}
    >
      <span class="relative">
        <Icon aria-hidden="true" class="size-5.5" weight={current === at ? "fill" : "regular"} />
        {#if count > 0}
          <span
            aria-hidden="true"
            class="absolute -top-1 left-3.5 @max-[17rem]:-right-0.5 @max-[17rem]:left-auto min-w-4.5 rounded-full bg-brand px-1 text-xs/4.5 font-semibold text-background tabular-nums"
            >{count}</span
          >
        {/if}
      </span>
      <!-- With large text there is room for the icons alone. -->
      <span class="@max-[17rem]:sr-only"
        >{title}{#if count > 0}<span class="sr-only">, {count} waiting</span>{/if}</span
      >
    </a>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
  </li>
{/snippet}
