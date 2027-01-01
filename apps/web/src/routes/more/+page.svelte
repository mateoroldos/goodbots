<script lang="ts">
  import { resolve } from "$app/paths";
  import BookmarkSimpleIcon from "phosphor-svelte/lib/BookmarkSimpleIcon";
  import CalendarBlankIcon from "phosphor-svelte/lib/CalendarBlankIcon";
  import FilesIcon from "phosphor-svelte/lib/FilesIcon";
  import PulseIcon from "phosphor-svelte/lib/PulseIcon";
  import RobotIcon from "phosphor-svelte/lib/RobotIcon";
  import SlidersHorizontalIcon from "phosphor-svelte/lib/SlidersHorizontalIcon";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import RowLink from "#lib/page/RowLink.svelte";
  import Rows from "#lib/page/Rows.svelte";
  import { readStanding } from "#lib/settings/read-standing.svelte.ts";
  import { needsYou } from "#lib/settings/settings-standing.ts";

  const settings = readStanding();

  const places = [
    { title: "Agents", href: resolve("/agents"), Icon: RobotIcon },
    { title: "Schedules", href: resolve("/schedules"), Icon: CalendarBlankIcon },
    { title: "Memory", href: resolve("/memory"), Icon: BookmarkSimpleIcon },
    { title: "Files", href: resolve("/files"), Icon: FilesIcon },
    { title: "Activity", href: resolve("/activity"), Icon: PulseIcon },
  ];

  const name = "font-medium underline-offset-4 group-hover:underline";
</script>

<PageTitle title="More" />
<PageBar title="More" />

<!-- What the sidebar lists and a phone has no room for in its bar. -->
<PageColumn>
  <Headline>More</Headline>
  <Rows>
    {#each places as { title, href, Icon } (href)}
      <RowLink {href} {Icon}><span class={["flex-1", name]}>{title}</span></RowLink>
    {/each}
    <RowLink href={resolve("/settings")} Icon={SlidersHorizontalIcon}>
      <span class="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
        <span class={name}>Settings</span>
        {#if Object.values(settings.current).includes(needsYou)}
          <span class="font-medium text-brand">{needsYou}</span>
        {/if}
      </span>
    </RowLink>
  </Rows>
</PageColumn>
