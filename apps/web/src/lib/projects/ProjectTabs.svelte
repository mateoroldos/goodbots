<script lang="ts">
  import type { ProjectId } from "@goodbots/domain/project";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import BookmarkSimpleIcon from "phosphor-svelte/lib/BookmarkSimpleIcon";
  import CalendarBlankIcon from "phosphor-svelte/lib/CalendarBlankIcon";
  import ChatCircleIcon from "phosphor-svelte/lib/ChatCircleIcon";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import SquaresFourIcon from "phosphor-svelte/lib/SquaresFourIcon";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";

  let { project }: { project: { readonly id: ProjectId; readonly title: string } } = $props();

  const waiting = $derived(
    (await waitingOnYou()).filter((approval) => approval.project?.id === project.id).length,
  );

  const tabs = $derived([
    {
      title: "Board",
      Icon: SquaresFourIcon,
      href: resolve("/projects/[projectId]", { projectId: project.id }),
    },
    {
      title: "Threads",
      Icon: ChatCircleIcon,
      href: resolve("/projects/[projectId]/threads", { projectId: project.id }),
    },
    {
      title: "Schedules",
      Icon: CalendarBlankIcon,
      href: resolve("/projects/[projectId]/schedules", { projectId: project.id }),
    },
    {
      title: "Memory",
      Icon: BookmarkSimpleIcon,
      href: resolve("/projects/[projectId]/memory", { projectId: project.id }),
    },
  ]);

  /** Where you go: its tab shows at once, while the page you leave stays until it is read. */
  const shown = $derived((navigating.to ?? page).url.pathname);
</script>

<!-- A narrow page, or a long title, puts the tabs on a line of their own. On a phone the header says the title. -->
<header
  class="mx-auto flex w-full max-w-272 flex-wrap items-center gap-x-3.5 gap-y-2 px-8 pt-3 text-sm font-medium max-sm:px-2.5 max-md:pt-1.5"
>
  <p class="flex min-w-0 items-center gap-2 max-md:hidden">
    <FolderIcon aria-hidden="true" class="size-4 shrink-0" /><span class="min-w-0 wrap-anywhere"
      >{project.title}</span
    >
  </p>
  <nav aria-label="Project">
    <ul class="flex flex-wrap gap-0.5">
      {#each tabs as { title, Icon, href } (href)}
        <li>
          <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved above -->
          <a
            {href}
            aria-current={page.url.pathname === href ? "page" : undefined}
            class={[
              "flex h-8 items-center gap-2 rounded-lg px-2.5 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-11",
              shown === href ? "bg-muted" : "text-muted-foreground",
            ]}
          >
            <Icon aria-hidden="true" class="size-4 shrink-0 max-md:hidden" />{title}
            {#if title === "Board" && waiting > 0}
              <span class="text-xs font-semibold text-brand tabular-nums"
                >{waiting}<span class="sr-only">&nbsp;waiting</span></span
              >
            {/if}
          </a>
          <!-- eslint-enable svelte/no-navigation-without-resolve -->
        </li>
      {/each}
    </ul>
  </nav>
</header>
