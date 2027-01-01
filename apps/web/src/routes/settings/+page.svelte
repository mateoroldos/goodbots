<script lang="ts">
  import { Predicate } from "effect";
  import CaretRightIcon from "phosphor-svelte/lib/CaretRightIcon";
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
  import { listToolSources, listUnreadLines } from "#lib/tools/tools.remote.ts";

  afterActivity(() => [installModel(), listDevices()]);

  afterTries(() => [listToolSources(), listUnreadLines()]);

  afterBot(() => [telegramChannel()]);

  const model = $derived(installModel().current);

  // A read that is slow, or fails, holds back only its own words: on a phone this is the way to all four.
  const standing = $derived(
    settingsStanding({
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
  <ul class="divide-y text-sm">
    {#each settingsPages as { title, href, Icon } (href)}
      <li>
        <!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in `settingsPages` -->
        <a
          {href}
          class="group flex items-center gap-3 rounded-sm py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:py-4"
        >
          <Icon aria-hidden="true" class="size-4 shrink-0" />
          <!-- Large text sends how it stands to a line below its name. -->
          <span class="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3">
            <span class="font-medium underline-offset-4 group-hover:underline">{title}</span>
            <span
              class={standing[title] === needsYou
                ? "font-medium text-brand"
                : "text-muted-foreground tabular-nums"}>{standing[title]}</span
            >
          </span>
          <CaretRightIcon aria-hidden="true" class="size-3 shrink-0 text-muted-foreground" />
        </a>
        <!-- eslint-enable svelte/no-navigation-without-resolve -->
      </li>
    {/each}
  </ul>
</PageColumn>
