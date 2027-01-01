<script lang="ts">
  /* eslint svelte/no-navigation-without-resolve: "off" -- who gives the page above resolved it; oxlint refuses a disable comment. */
  import CaretLeftIcon from "phosphor-svelte/lib/CaretLeftIcon";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { Button } from "@goodbots/ui/ui/button";
  import { waitingOnYou } from "#lib/approvals/approvals.remote.ts";
  import { needsYou } from "#lib/approvals/needs-you.ts";
  import { wayBack } from "#lib/page/way-back.ts";

  interface Props {
    /** The page above this one, for when you came from nowhere in goodbots. */
    href: string;
  }

  let { href }: Props = $props();

  /** What needs you somewhere else: this thread or project shows its own. */
  const elsewhere = $derived(
    (await waitingOnYou()).filter(
      ({ thread, project }) =>
        (thread === undefined || thread.id !== page.params.threadId) &&
        (project === undefined || project.id !== page.params.projectId),
    ).length,
  );

  /** Goes to the page you came from, at the place you left it. */
  function goBack(event: MouseEvent) {
    // It opens the page above in another tab or window.
    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }

    event.preventDefault();

    // A browser without the Navigation API goes to the page above.
    const trail = "navigation" in window ? window.navigation : undefined;

    const way = wayBack(
      trail?.entries().flatMap(({ url }) => url ?? []) ?? [],
      trail?.currentEntry?.index ?? -1,
      href,
    );

    if (way.kind === "steps") {
      history.go(-way.steps);
    } else {
      void goto(way.href, { replace: true });
    }
  }
</script>

<!-- The way back on a phone, where a page under another one has no menu. It says what waits meanwhile, as a messages app
     does. -->
<Button
  {href}
  variant="ghost"
  class="gap-0.5 px-3 md:hidden"
  aria-label={elsewhere > 0 ? `Back. ${needsYou(elsewhere)}` : "Back"}
  onclick={goBack}
  ><CaretLeftIcon aria-hidden="true" class="size-5" />{#if elsewhere > 0}<span
      aria-hidden="true"
      class="text-xs font-semibold text-brand tabular-nums">{elsewhere}</span
    >{/if}</Button
>
