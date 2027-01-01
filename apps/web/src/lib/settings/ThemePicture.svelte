<script lang="ts">
  import type { Theme } from "#lib/settings/theme.ts";

  let { theme }: { theme: Theme } = $props();
</script>

{#snippet page(of: "light" | "dark", isHalf = false)}
  <span
    class={[
      of,
      "col-start-1 row-start-1 flex bg-background",
      isHalf && "[clip-path:polygon(100%_0,100%_100%,0_100%)]",
    ]}
  >
    <span class="grid w-1/4 content-start gap-1.5 border-r bg-sidebar p-1.5 sm:p-2.5">
      <span class="h-1 rounded-full bg-foreground/80"></span>
      <span class="h-1 rounded-full bg-muted-foreground/40"></span>
      <span class="h-1 rounded-full bg-muted-foreground/40"></span>
    </span>
    <span class="grid flex-1 content-start gap-1.5 p-1.5 sm:gap-2 sm:p-2.5">
      <span class="h-1.5 w-2/3 rounded-full bg-foreground/80"></span>
      <span class="h-4 rounded-sm bg-brand/20 sm:h-6"></span>
      <span class="h-4 rounded-sm border bg-card sm:h-8"></span>
    </span>
  </span>
{/snippet}

<!-- A page of goodbots in this theme's own colours, whichever is on: half of each for the device's. -->
<span aria-hidden="true" class="grid aspect-4/3 overflow-hidden rounded-lg border">
  {#if theme === "system"}
    {@render page("light")}
    {@render page("dark", true)}
  {:else}
    {@render page(theme)}
  {/if}
</span>
