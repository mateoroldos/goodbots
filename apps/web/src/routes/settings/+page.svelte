<script lang="ts">
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import RowLink from "#lib/page/RowLink.svelte";
  import Rows from "#lib/page/Rows.svelte";
  import { readStanding } from "#lib/settings/read-standing.svelte.ts";
  import { needsYou } from "#lib/settings/settings-standing.ts";
  import { settingsPages } from "#lib/settings/settings-pages.ts";

  const standing = readStanding();
</script>

<PageTitle title="Settings" />
<PageBar title="Settings" />

<PageColumn>
  <Headline>Settings</Headline>
  <Rows>
    {#each settingsPages as { title, href, Icon } (href)}
      <RowLink {href} {Icon}>
        <!-- Large text sends how it stands to a line below its name. -->
        <span class="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
          <span class="font-medium underline-offset-4 group-hover:underline">{title}</span>
          <span
            class={standing.current[title] === needsYou
              ? "font-medium text-brand"
              : "text-muted-foreground tabular-nums"}>{standing.current[title]}</span
          >
        </span>
      </RowLink>
    {/each}
  </Rows>
</PageColumn>
