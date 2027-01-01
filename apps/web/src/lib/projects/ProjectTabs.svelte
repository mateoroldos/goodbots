<script lang="ts">
  import type { ProjectId } from "@goodbots/domain/project";
  import { resolve } from "$app/paths";
  import { navigating, page } from "$app/state";
  import FolderIcon from "phosphor-svelte/lib/FolderIcon";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import BackButton from "#lib/page/BackButton.svelte";
  import Bar from "#lib/page/Bar.svelte";

  let { project }: { project: { readonly id: ProjectId; readonly title: string } } = $props();

  const waiting = $derived(
    (await waitingOnYou()).filter((approval) => approval.project?.id === project.id).length,
  );

  const tabs = $derived([
    {
      title: "Board",
      href: resolve("/projects/[projectId]", { projectId: project.id }),
      waiting,
    },
    {
      title: "Threads",
      href: resolve("/projects/[projectId]/threads", { projectId: project.id }),
    },
    {
      title: "Schedules",
      href: resolve("/projects/[projectId]/schedules", { projectId: project.id }),
    },
    {
      title: "Memory",
      href: resolve("/projects/[projectId]/memory", { projectId: project.id }),
    },
  ]);

  /** Keeps what has the focus from under this bar, also where large text makes two rows of the tabs. */
  const keepClear = (bar: HTMLElement) => {
    const { style } = document.documentElement;

    const sized = new ResizeObserver(() => {
      style.scrollPaddingTop = `${bar.offsetHeight + 8}px`;
    });

    sized.observe(bar);

    return () => {
      sized.disconnect();
      style.scrollPaddingTop = "";
    };
  };

  /** Where you go: its tab shows at once, while the page you leave stays until it is read. */
  const shown = $derived((navigating.to ?? page).url.pathname);
</script>

<!-- The tabs stand in the middle, apart from the name. Where both don't fit, they go to the right, and on a phone they
     have a row of their own. -->
<Bar
  {@attach keepClear}
  class="grid items-center gap-4 px-6 text-sm font-medium max-md:gap-0 max-md:px-2 max-md:pb-1 md:h-13 md:max-lg:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
>
  <p class="flex min-w-0 items-center gap-2 max-md:h-14 max-md:gap-1 max-md:text-base">
    <BackButton href={resolve("/projects")} />
    <FolderIcon aria-hidden="true" class="size-4 shrink-0 max-md:hidden" /><span
      class="max-md:line-clamp-2 max-md:leading-tight max-md:wrap-anywhere md:truncate"
      title={project.title}>{project.title}</span
    >
  </p>
  <nav aria-label="Project">
    <ul class="flex flex-wrap gap-0.5 max-md:justify-between">
      {#each tabs as { title, href, waiting = 0 } (href)}
        <li>
          <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `tabs` -->
          <a
            {href}
            aria-current={page.url.pathname === href ? "page" : undefined}
            class={[
              "flex h-8 items-center gap-2 rounded-lg px-3 max-[23rem]:px-2 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-11",
              shown === href ? "bg-muted" : "text-muted-foreground",
            ]}
          >
            {title}
            {#if waiting > 0}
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
</Bar>
