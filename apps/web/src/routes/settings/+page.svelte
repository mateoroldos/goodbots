<script lang="ts">
  import { Predicate } from "effect";
  import { afterActivity, afterBot, afterTries } from "#lib/activity/after-activity.svelte.ts";
  import { telegramChannel } from "#lib/channels/channels.remote.ts";
  import { listDevices } from "#lib/devices/devices.remote.ts";
  import { installModel } from "#lib/models/models.remote.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { needsYou, settingsStanding } from "#lib/settings/settings-standing.ts";
  import { settingsPages } from "#lib/settings/settings-pages.ts";
  import { yourTimezone } from "#lib/time/timezone.remote.ts";
  import { listToolSources, listUnreadLines } from "#lib/tools/tools.remote.ts";
  import Rows from "#lib/page/Rows.svelte";
  import RowLink from "#lib/page/RowLink.svelte";

  afterActivity(() => [installModel(), listDevices(), yourTimezone()]);

  afterTries(() => [listToolSources(), listUnreadLines()]);

  afterBot(() => [telegramChannel()]);

  const model = $derived(installModel().current);
  const timezone = $derived(yourTimezone());

  // A read that is slow, or fails, holds back only its own words: on a phone this is the way to all of them.
  const standing = $derived(
    settingsStanding({
      time: timezone.ready ? { zone: timezone.current } : undefined,
      model: model && {
        ...model,
        isUnanswered: Predicate.isTagged(model.check, "Unanswered"),
      },
      sources: listToolSources().current,
      unread: listUnreadLines().current,
      telegram: telegramChannel().current,
      devices: listDevices().current,
    }),
  );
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
            class={standing[title] === needsYou
              ? "font-medium text-brand"
              : "text-muted-foreground tabular-nums"}>{standing[title]}</span
          >
        </span>
      </RowLink>
    {/each}
  </Rows>
</PageColumn>
