<script lang="ts">
  import Headline from "#lib/page/Headline.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
  import SettingsNav from "#lib/settings/SettingsNav.svelte";
  import { chooseTheme, theme, Theme } from "#lib/settings/theme.ts";
  import { themeWords } from "#lib/settings/theme-words.ts";
  import ThemePicture from "#lib/settings/ThemePicture.svelte";

  const headlines = {
    system: "goodbots looks as your device does",
    light: "goodbots is light",
    dark: "goodbots is dark",
  };
</script>

<PageTitle title="Appearance" />
<SettingsNav title="Appearance" />

<PageColumn>
  <div class="grid gap-2">
    <Headline>{headlines[theme.current ?? "system"]}</Headline>
    <p class="text-sm text-muted-foreground">In this browser. Your others keep their own.</p>
  </div>

  <fieldset class="grid grid-cols-3 gap-3 sm:gap-4">
    <legend class="sr-only">Theme</legend>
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
