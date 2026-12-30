<script lang="ts">
  import { action } from "#lib/action.svelte.ts";
  import type { LinkView } from "#lib/links/links.remote.ts";
  import { bringBackLink, removeLink } from "#lib/links/links.remote.ts";
  import OpenLink from "#lib/links/OpenLink.svelte";
  import OutsideBadge from "#lib/outside/OutsideBadge.svelte";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import AgentText from "#lib/text/AgentText.svelte";

  interface Props {
    link: LinkView;
    /** Runs as you press it, for the list to keep its row. */
    onpress: () => void;
  }

  let { link, onpress }: Props = $props();

  const changing = action(async () => {
    onpress();

    await (link.isRemoved ? bringBackLink : removeLink)(link.id);
  });
</script>

<li class="group/row flex flex-wrap items-center gap-x-3 border-b sm:py-1.5">
  <div class="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-x-2 gap-y-1">
    {#if link.isRemoved}
      <span class="min-w-0 pl-5 wrap-anywhere text-muted-foreground line-through"
        ><AgentText text={link.title} /></span
      >
    {:else}
      <OpenLink {link} />
      {#if link.outside}<OutsideBadge outside={link.outside} />{/if}
    {/if}
  </div>
  <span role="status" class="text-xs text-muted-foreground">{link.isRemoved ? "Removed" : ""}</span>
  <!-- One button for both, so the keyboard stays on it. With a mouse it shows on the row you are on. -->
  <WorkButton
    variant="ghost"
    size="sm"
    class={[
      "-mr-2.5 text-muted-foreground max-sm:h-11",
      !link.isRemoved && "[@media(hover:hover)]:not-focus-visible:not-group-hover/row:opacity-0",
    ]}
    aria-label="{link.isRemoved ? 'Undo, bring back' : 'Remove'}: {link.title}"
    isWorking={changing.isWorking}
    onclick={changing.run}>{link.isRemoved ? "Undo" : "Remove"}</WorkButton
  >
  {#if changing.failure !== undefined}
    <p role="alert" class="w-full pb-1 text-sm text-destructive">{changing.failure}</p>
  {/if}
</li>
