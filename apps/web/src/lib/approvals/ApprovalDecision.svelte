<script lang="ts">
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import { ignoreHeldKey, pressGuard } from "#lib/approvals/press.svelte.ts";
  import type { Standing } from "#lib/approvals/standing.ts";
  import { failureOf } from "#lib/approvals/standing.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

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

  // Its decision is on its way, or made and about to close the sheet.
  const isBusy = $derived(standing.kind !== "open");

  /** The one you pressed, while its answer is on its way. */
  const deciding = $derived(standing.kind === "deciding" ? standing.decision : undefined);

  let buttons = $state<HTMLElement>();

  const isMeant = pressGuard(
    () => approval,
    () => buttons,
  );

  function press(event: MouseEvent, decision: "approved" | "denied") {
    if (!isBusy && isMeant(event)) {
      ondecide(decision);
    }
  }

  // A name can be as long as a host's, so a label wraps instead of leaving the card.
  // On a phone the two fill the width.
  const button =
    "h-auto min-h-9 min-w-0 py-1.5 wrap-anywhere whitespace-normal max-md:min-h-12 max-md:flex-1 max-md:text-[0.9375rem]";
</script>

<!-- Never pinned: it comes after all it decides on, so you pass that to reach it. -->
<div class={["grid gap-2", !inThread && "max-md:pt-1 max-md:pb-6"]}>
  {#if failure !== undefined}
    <p role="alert" class="wrap-anywhere text-destructive">{failure}</p>
  {/if}

  {#if standing.kind !== "gone"}
    <div bind:this={buttons} class="flex gap-2">
      <WorkButton
        variant={isFilled ? "default" : "outline"}
        class={[button, isFilled && "bg-brand text-brand-foreground hover:bg-brand/90"]}
        isWorking={deciding === "approved"}
        isBlocked={isBusy}
        onkeydown={ignoreHeldKey}
        onclick={(event) => press(event, "approved")}>{approval.call.approve}</WorkButton
      >
      <WorkButton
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
