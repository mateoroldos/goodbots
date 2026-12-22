<script lang="ts">
  import { resolve } from "$app/paths";
  import { IsMobile } from "@goodbots/ui/hooks/is-mobile.svelte.js";
  import { Sheet, SheetContent, SheetTitle } from "@goodbots/ui/ui/sheet";
  import ApprovalCard from "#lib/approvals/ApprovalCard.svelte";
  import type { Waiting } from "#lib/approvals/approvals.remote.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import Age from "#lib/time/Age.svelte";

  interface Props {
    /** The approval it shows, which stays as you opened it once it is decided. */
    approval: Waiting;
    open: boolean;
    /** It was decided, but not here. */
    isGone: boolean;
    deciding: boolean;
    failed: string | undefined;
    ondecide: (decision: "approved" | "denied") => void;
    onclose: () => void;
    /** Runs as it closes, to move focus back to the page. */
    onrefocus: () => void;
  }

  let { approval, open, isGone, deciding, failed, ondecide, onclose, onrefocus }: Props = $props();

  const isPhone = new IsMobile();

  let title = $state<HTMLElement | null>(null);
</script>

<!--
  Enters at 200ms and leaves at 150ms, easing out. Reduced motion shows it in place.
  A side's own classes carry its attribute, so what replaces them does too.
-->
<Sheet bind:open={() => open, (isOpen) => !isOpen && onclose()}>
  <SheetContent
    side={isPhone.current ? "bottom" : "right"}
    class="max-md:[&_[data-slot=sheet-close]]:top-1.5 max-md:[&_[data-slot=sheet-close]]:right-1.5 max-md:[&_[data-slot=sheet-close]]:size-11 gap-0 overflow-hidden ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:animate-none! data-[side=bottom]:max-h-[92dvh] data-[side=bottom]:rounded-t-2xl data-[side=right]:inset-y-2.5 data-[side=right]:right-2.5 data-[side=right]:h-auto data-[side=right]:w-110 data-[side=right]:rounded-2xl data-[side=right]:border data-[side=right]:sm:max-w-110"
    onOpenAutoFocus={(event) => {
      // The title, not the first button: a key still held must not decide it unseen.
      event.preventDefault();
      title?.focus();
    }}
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      onrefocus();
    }}
  >
    <!-- The close button sits at its right. -->
    <p class="pt-4 pr-14 pb-2 pl-5 text-muted-foreground wrap-anywhere md:pl-6">
      <AgentText text={approval.who} />{#if approval.isOutside}, outside goodbots{/if}{#if approval.project},
        in <a
          href={resolve("/projects/[projectId]", { projectId: approval.project.id })}
          class="underline-offset-4 hover:text-foreground hover:underline"
          ><AgentText text={approval.project.title} /></a
        >{/if}&nbsp;· <Age at={approval.askedAt} />
    </p>

    <div class="min-h-0 overflow-y-auto overscroll-contain scroll-pb-24 px-5 pt-1.5 md:px-6">
      <SheetTitle bind:ref={title}>
        {#snippet child({ props })}
          <ApprovalCard {approval} {isGone} {deciding} {failed} {ondecide} titleProps={props} />
        {/snippet}
      </SheetTitle>
    </div>
  </SheetContent>
</Sheet>
