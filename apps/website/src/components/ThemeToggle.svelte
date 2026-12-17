<script lang="ts">
  import MoonIcon from "phosphor-svelte/lib/MoonIcon";
  import SunIcon from "phosphor-svelte/lib/SunIcon";
  import { Button } from "#lib/components/ui/button/index.js";

  // The inline script in Layout.astro applies the stored choice before first paint.
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");

    localStorage.setItem("theme", dark ? "dark" : "light");
  }
</script>

<Button variant="ghost" size="icon" onclick={toggle} aria-label="Switch between light and dark">
  <SunIcon class="dark:hidden" />
  <MoonIcon class="hidden dark:block" />
</Button>
