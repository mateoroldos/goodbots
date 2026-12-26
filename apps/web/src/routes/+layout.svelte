<script lang="ts">
  import "../app.css";
  import { page } from "$app/state";
  import AppFrame from "#lib/sidebar/AppFrame.svelte";
  import christmasMark from "@goodbots/ui/brand/mark-christmas.svg?url&no-inline";
  import christmas from "@goodbots/ui/brand/christmas.js?raw";
  import mark from "@goodbots/ui/brand/mark.svg?url&no-inline";

  let { children } = $props();

  // As text, since the script changes the link before Svelte takes over the page.
  const tabIcon = `<link rel="icon" type="image/svg+xml" href="${mark}" data-christmas="${christmasMark}"><script>${christmas}</${"script"}>`;
</script>

<!-- eslint-disable-next-line svelte/no-at-html-tags -- our own files -->
<svelte:head>{@html tabIcon}</svelte:head>

<!-- Nothing is read for a browser that isn't signed in. The tab a service sends you back to says one thing and closes. -->
{#if page.route.id === "/sign-in" || page.route.id === "/connections/callback"}
  {@render children()}
{:else}
  <AppFrame>{@render children()}</AppFrame>
{/if}
