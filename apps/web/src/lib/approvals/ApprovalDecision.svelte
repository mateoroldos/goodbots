<script lang="ts">
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import { ignoreHeldKey, pressGuard } from "#lib/approvals/press.svelte.ts";
  import type { Standing } from "#lib/approvals/standing.ts";
  import { failureOf } from "#lib/approvals/standing.ts";
  import { offline } from "#lib/page/offline.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";
  import Failure from "#lib/page/Failure.svelte";

  interface Props {
    approval: WaitingApproval;
    standing: Standing;
    ondecide: (decision: "approved" | "denied") => void;
    /** As the card takes it. */
    inThread?: { readonly isFirst: boolean } | undefined;
  }

  let { approval, standing, ondecide, inThread }: Props = $props();

  const isFilled = $derived(inThread?.isFirst ?? true);

  const failure = $derived(failureOf(standing));

  // Its decision is on its way, or made and about to close the sheet. Offline, none would get there.
  const isBusy = $derived(standing.kind !== "open" || offline.current);

  /** The one you pressed, while its answer is on its way. */
  const deciding = $derived(standing.kind === "deciding" ? standing.decision : undefined);

  let approving = $state<HTMLElement | null>(null);
  let declining = $state<HTMLElement | null>(null);

  // Each for itself: what covers one, or the gap between them, doesn't stop the other.
  const isMeant = {
    approved: pressGuard(
      () => approval,
      () => approving,
    ),
    denied: pressGuard(
      () => approval,
      () => declining,
    ),
  };

  function press(event: MouseEvent, decision: "approved" | "denied") {
    if (!isBusy && isMeant[decision](event)) {
      ondecide(decision);
    }
  }

  // A name can be as long as a host's, so a label wraps instead of leaving the card.
  // On a phone the two fill the width.
  const button =
    "h-auto min-h-9 min-w-0 py-1.5 wrap-anywhere whitespace-normal max-md:min-h-12 max-md:flex-1 max-md:text-base";
</script>

<!-- Never pinned: it comes after all it decides on, so you pass that to reach it. -->
<div class={["grid gap-2", !inThread && "max-md:pt-1 max-md:pb-foot-6"]}>
  <!-- Offline, the words under it say the same. -->
  <Failure why={!offline.current ? failure : undefined} />

  <p role="status" class="empty:hidden">
    {#if offline.current && standing.kind === "open"}Can’t reach goodbots. You can answer once it’s
      back.{/if}
  </p>

  {#if standing.kind !== "gone"}
    <div class="flex gap-2">
      <WorkButton
        bind:ref={approving}
        variant={isFilled ? "default" : "outline"}
        class={[button, isFilled && "bg-brand text-brand-foreground hover:bg-brand/90"]}
        isWorking={deciding === "approved"}
        isBlocked={isBusy}
        onkeydown={ignoreHeldKey}
        onclick={(event) => press(event, "approved")}>{approval.call.approve}</WorkButton
      >
      <WorkButton
        bind:ref={declining}
        variant="outline"
        class={button}
        isWorking={deciding === "denied"}
        isBlocked={isBusy}
        onkeydown={ignoreHeldKey}
        onclick={(event) => press(event, "denied")}>{approval.call.decline}</WorkButton
      >
    </div>
  {:else if failure === undefined}
    <p role="status">This was decided somewhere else.</p>
  {/if}
</div>
