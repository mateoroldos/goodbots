<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import PageBar from "#lib/page/PageBar.svelte";
  import { settingsPages } from "#lib/settings/settings-pages.ts";
  import SidebarLink from "#lib/sidebar/SidebarLink.svelte";
  import { SidebarMenu } from "@goodbots/ui/ui/sidebar";

  let { title }: { title: string } = $props();
</script>

<PageBar {title} parents={[{ title: "Settings", href: resolve("/settings") }]} />

<!-- Beside the page, which `PageColumn` keeps clear of it. Without the room for both, the way back leads to the list. -->
<nav data-beside aria-label="Settings" class="sticky top-13 z-10 h-0 max-lg:hidden">
  <SidebarMenu class="absolute top-6 left-4 w-44">
    {#each settingsPages as { title: name, href, Icon } (href)}
      <SidebarLink {href} isActive={page.url.pathname === href}>
        <Icon aria-hidden="true" />{name}
      </SidebarLink>
    {/each}
  </SidebarMenu>
</nav>
