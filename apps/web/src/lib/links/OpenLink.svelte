<script lang="ts">
  import GlobeSimpleIcon from "phosphor-svelte/lib/GlobeSimpleIcon";
  import type { LinkView } from "#lib/links/links.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";

  let { link }: { link: Pick<LinkView, "title" | "url" | "host" | "brand"> } = $props();

  const { pathname, search, hash } = $derived(new URL(link.url));

  const isNamed = $derived(link.title !== link.host);

  // What tells two pages of one site apart, when its site is all its name says.
  const beside = $derived(isNamed ? link.host : `${pathname}${search}${hash}`.replace(/^\/$/, ""));
</script>

<!-- Its name can say another site than the one it opens, so that always stands beside it. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
  href={link.url}
  title={link.url}
  target="_blank"
  rel="noopener noreferrer"
  class="group/link flex min-w-0 items-baseline gap-x-1.5 rounded-sm wrap-anywhere outline-none max-md:py-3 focus-visible:ring-3 focus-visible:ring-ring/50"
>
  {#if link.brand}
    <img
      src={link.brand.src}
      alt=""
      class={[
        "mt-0.75 size-3.5 shrink-0 self-start object-contain",
        link.brand.isBlack && "dark:invert",
      ]}
    />
  {:else}
    <GlobeSimpleIcon
      aria-hidden="true"
      class="mt-0.75 size-3.5 shrink-0 self-start text-muted-foreground"
    />
  {/if}
  <span class="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
    <span class="min-w-0 font-medium underline-offset-4 group-hover/link:underline"
      ><AgentText text={link.title} /></span
    >
    {#if beside !== ""}
      <!-- A path can be cut, a site never. -->
      <span class={["min-w-0 text-xs text-muted-foreground", !isNamed && "line-clamp-1 break-all"]}
        >{beside}</span
      >
    {/if}
  </span>
</a>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
