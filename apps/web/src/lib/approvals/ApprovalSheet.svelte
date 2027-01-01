<script lang="ts">
  import { resolve } from "$app/paths";
  import { SheetTitle } from "@goodbots/ui/ui/sheet";
  import AgentName from "#lib/agents/AgentName.svelte";
  import ApprovalCard from "#lib/approvals/ApprovalCard.svelte";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import type { Standing } from "#lib/approvals/standing.ts";
  import SideSheet from "#lib/page/SideSheet.svelte";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    /** The approval it shows, which stays as it last waited once it is decided. */
    approval: WaitingApproval;
    open: boolean;
    standing: Standing;
    ondecide: (decision: "approved" | "denied") => void;
    onclose: () => void;
    /** Runs as it closes, to move focus back to the page. */
    onrefocus: () => void;
  }

  let { approval, open, standing, ondecide, onclose, onrefocus }: Props = $props();

  let title = $state<HTMLElement | null>(null);
</script>

<SideSheet {open} {title} {onclose} {onrefocus}>
  <!-- The close button sits at its right. -->
  <p class="pt-4 pr-14 pb-2 pl-5 text-muted-foreground wrap-anywhere md:pl-6">
    {#if approval.isOutside}<AgentText text={approval.who} />, outside goodbots{:else}<AgentName
        agent={{ name: approval.who, face: approval.face }}
      />{/if}{#if approval.project}, in <a
        href={resolve("/projects/[projectId]", { projectId: approval.project.id })}
        class="underline-offset-4 hover:text-foreground hover:underline"
        ><AgentText text={approval.project.title} /></a
      >{/if}&nbsp;·&nbsp;<Age at={approval.askedAt} />
  </p>

  <div class="min-h-0 overflow-y-auto overscroll-contain px-5 pt-1.5 md:px-6">
    <SheetTitle bind:ref={title}>
      {#snippet child({ props })}
        <ApprovalCard {approval} {standing} {ondecide} titleProps={props} />
      {/snippet}
    </SheetTitle>
  </div>
</SideSheet>
