<script lang="ts">
  import "../app.css";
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

<AppFrame>{@render children()}</AppFrame>
