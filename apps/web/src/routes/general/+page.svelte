<script lang="ts">
  import { afterDates } from "#lib/activity/after-activity.svelte.ts";
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import { listSchedules } from "#lib/schedules/schedules.remote.ts";
  import SettingsNav from "#lib/settings/SettingsNav.svelte";
  import { chooseTheme, theme, Theme } from "#lib/settings/theme.ts";
  import { themeWords } from "#lib/settings/theme-words.ts";
  import ThemePicture from "#lib/settings/ThemePicture.svelte";
  import { yourTimezone } from "#lib/time/timezone.remote.ts";
  import YourTimezone from "#lib/time/YourTimezone.svelte";
  import { cityOf } from "#lib/time/zones.ts";

  afterDates(() => [listSchedules(), yourTimezone()]);

  const zone = $derived(await yourTimezone());
  const { coming, paused } = $derived(await listSchedules());

  const id = $props.id();
</script>

<PageTitle title="General" />
<SettingsNav title="General" />

<PageColumn>
  <header class="grid gap-3">
    <Headline>
      {zone === undefined ? "goodbots has no time zone" : `goodbots is on ${cityOf(zone)} time`}
    </Headline>
    <YourTimezone kept={coming.length + paused.length} />
  </header>

  <fieldset aria-describedby={id} class="grid grid-cols-3 gap-3 sm:gap-4">
    <legend class="text-xs font-medium text-muted-foreground">Theme</legend>
    <p {id} class="col-span-full text-sm text-muted-foreground">
      In this browser. Your others keep their own.
    </p>
    {#each Theme.literals as one (one)}
      <label
        class="group grid cursor-pointer gap-2 text-center text-sm text-muted-foreground has-checked:font-medium has-checked:text-foreground hover:text-foreground"
      >
        <input
          type="radio"
          name="theme"
          value={one}
          checked={theme.current === one}
          onchange={() => chooseTheme(one)}
          class="peer sr-only"
        />
        <span
          class="rounded-xl p-1 ring-1 ring-transparent group-has-checked:ring-2 group-has-checked:ring-foreground peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring/50"
          ><ThemePicture theme={one} /></span
        >
        {themeWords[one]}
      </label>
    {/each}
  </fieldset>
</PageColumn>
