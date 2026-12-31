<script lang="ts">
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "@goodbots/ui/ui/breadcrumb";
  import BackButton from "#lib/page/BackButton.svelte";
  import Bar from "#lib/page/Bar.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  interface Props {
    /** The page's name, as the sidebar or its list says it. */
    title: string;
    /** The pages it is under, the nearest last. */
    parents?: ReadonlyArray<{ readonly title: string; readonly href: string }>;
    /** Where Back goes on a phone, for a page under none that has no bar at its foot. */
    up?: string;
  }

  let { title, parents = [], up }: Props = $props();

  const back = $derived(parents.at(-1)?.href ?? up);

  /** Only a long name is cut where the path has no room, so its short parts stay whole. */
  const givesWay = (name: string) => (name.length > 16 ? "min-w-0" : "md:shrink-0 max-md:min-w-0");
</script>

<!-- Where you are. On a phone, a page under another one has this, with the way back; for the others the headline is
     enough. -->
<Bar
  data-back={back && ""}
  class={[
    "flex items-center max-md:h-14 max-md:gap-1 max-md:px-2 md:h-13 md:px-6",
    !back && "max-md:hidden",
  ]}
>
  {#if back}<BackButton href={back} />{/if}
  <Breadcrumb class="min-w-0">
    <BreadcrumbList class="flex-nowrap gap-2 font-medium">
      {#each parents as { title: name, href } (href)}
        <BreadcrumbItem class={[givesWay(name), "max-md:hidden"]}>
          <BreadcrumbLink
            {href}
            title={name}
            class="truncate rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >{name}</BreadcrumbLink
          >
        </BreadcrumbItem>
        <BreadcrumbSeparator class="font-normal opacity-60 max-md:hidden">/</BreadcrumbSeparator>
      {/each}
      <BreadcrumbItem class={givesWay(title)}>
        <BreadcrumbPage {title} class="truncate font-medium max-md:text-base"
          ><AgentText text={title} /></BreadcrumbPage
        >
      </BreadcrumbItem>
    </BreadcrumbList>
  </Breadcrumb>
</Bar>
