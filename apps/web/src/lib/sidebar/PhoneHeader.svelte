<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import EqualsIcon from "phosphor-svelte/lib/EqualsIcon";
  import PlusIcon from "phosphor-svelte/lib/PlusIcon";
  import { newThreadHref } from "#lib/sidebar/new-thread.ts";
  import Wordmark from "#lib/sidebar/Wordmark.svelte";
  import { listThreads } from "#lib/threads/threads.remote.ts";
  import { Button } from "@goodbots/ui/ui/button";
  import { useSidebar } from "@goodbots/ui/ui/sidebar";

  const sidebar = useSidebar();

  const threads = $derived(await listThreads());
</script>

<!-- Below a tablet's width the sidebar is a sheet; this bar opens it. `app.html` keeps what has the focus from under it. -->
<header class="sticky top-0 z-20 flex h-14 shrink-0 items-center bg-background px-2 md:hidden">
  <Button
    variant="ghost"
    size="icon"
    class="size-11"
    aria-label="Menu"
    aria-haspopup="dialog"
    aria-expanded={sidebar.openMobile}
    onclick={() => sidebar.toggle()}><EqualsIcon aria-hidden="true" class="size-5" /></Button
  >
  <a href={resolve("/")}><Wordmark /></a>
  <Button
    href={newThreadHref(page, threads)}
    variant="ghost"
    size="icon"
    class="ml-auto size-11"
    aria-label="New thread"><PlusIcon aria-hidden="true" class="size-5" /></Button
  >
</header>
