<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";
  import type { WaitingApproval } from "#lib/approvals/approvals.remote.ts";
  import { ignoreHeldKey, pressGuard } from "#lib/approvals/press.svelte.ts";
  import type { Standing } from "#lib/approvals/standing.ts";
  import { failureOf } from "#lib/approvals/standing.ts";

  interface Props {
    approval: WaitingApproval;
    standing: Standing;
    ondecide: (decision: "approved" | "denied") => void;
    /** As the card takes it. */
    inThread?: { readonly isFirst: boolean; readonly place: string } | undefined;
  }

  let { approval, standing, ondecide, inThread }: Props = $props();

  const isFilled = $derived(inThread?.isFirst ?? true);

  const failure = $derived(failureOf(standing));

  // Its decision is on its way, or made and about to close the sheet.
  const isBusy = $derived(standing.kind !== "open");

  const isMeant = pressGuard(() => inThread?.place);

  function press(decision: "approved" | "denied") {
    if (!isBusy && isMeant()) {
      ondecide(decision);
    }
  }

  // The buttons wait with `aria-disabled`: `disabled` would drop the focus a failed decision needs to try again.
  // A name can be as long as a host's, so a label wraps instead of leaving the card.
  const button =
    "h-auto min-h-11 min-w-0 py-1.5 wrap-anywhere whitespace-normal md:min-h-9 aria-disabled:opacity-50";

  /** On a phone the two fill the card. */
  const sized = "max-md:min-h-12 max-md:flex-1 max-md:text-[0.9375rem]";
</script>

<div
  class={["grid gap-2", !inThread && "sticky bottom-0 -mx-1 bg-popover px-1 pt-3 pb-4 max-md:pb-6"]}
>
  {#if failure !== undefined}
    <p role="alert" class="wrap-anywhere text-destructive">{failure}</p>
  {/if}

  {#if standing.kind !== "gone"}
    <div class="flex gap-2">
      <Button
        variant={isFilled ? "default" : "outline"}
        class={[
          button,
          inThread ? sized : "flex-1",
          isFilled && "bg-brand text-brand-foreground hover:bg-brand/90",
        ]}
        aria-disabled={isBusy}
        onkeydown={ignoreHeldKey}
        onclick={() => press("approved")}>{approval.call.approve}</Button
      >
      <Button
        variant="outline"
        class={[button, inThread ? sized : "flex-1"]}
        aria-disabled={isBusy}
        onkeydown={ignoreHeldKey}
        onclick={() => press("denied")}>{approval.call.decline}</Button
      >
    </div>
  {:else if failure === undefined}
    <p role="status">This was decided somewhere else.</p>
  {/if}
</div>
