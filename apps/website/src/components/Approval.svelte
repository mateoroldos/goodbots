<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  interface Props {
    avatar: string;
    // The brand mark of the Connection the message goes out on, rendered by the page.
    channel?: Snippet;
  }

  type Decision = "waiting" | "sent" | "declined";

  const { avatar, channel }: Props = $props();

  let decision = $state<Decision>("waiting");
  let approvals = $state(0);

  const status = $derived(
    {
      waiting: { label: "Waiting on you", tone: "text-brand", dot: "bg-brand" },
      sent: { label: "Sent", tone: "text-success", dot: "bg-success" },
      declined: { label: "Not sent", tone: "text-muted-foreground", dot: "bg-muted-foreground" },
    }[decision],
  );

  // An Approval acts once however many times you approve it: the count goes up, the message does not go out again.
  function approve() {
    decision = "sent";
    approvals += 1;
  }

  // The second button stays the same element in every state, so keyboard focus never falls off the card.
  function declineOrReset() {
    decision = decision === "waiting" ? "declined" : "waiting";
    approvals = 0;
  }
</script>

<div class="surface text-sm">
  <div class="flex items-center gap-2 border-b px-4 py-3 text-[13px]">
    <span class={["flex items-center gap-1.5 font-semibold", status.tone]}>
      <span class={["size-1.75 rounded-full", status.dot]} aria-hidden="true"></span>
      {status.label}
    </span>
    <span class="text-muted-foreground">Trip to Rio</span>
    <span class="flex-1"></span>
    <img
      src={avatar}
      alt=""
      width="20"
      height="20"
      loading="lazy"
      decoding="async"
      class="size-5 rounded-[5px] [image-rendering:pixelated]"
    />
    <span>Randal</span>
  </div>

  <div class="px-5 pt-5 pb-2">
    <p class="font-serif text-2xl leading-tight">Send Tomi the flight summary</p>
    <p class="mt-1.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
      {@render channel?.()}
      On WhatsApp, only to Tomi, with 1&nbsp;attachment.
    </p>
  </div>

  <p class="mx-5 my-3 rounded-lg border px-4 py-3.5 font-serif text-lg leading-normal text-pretty">
    Tomi! Flight update: Juli is set, Sofi not yet. Here’s a screenshot of the spreadsheet.
  </p>

  <div class="flex flex-wrap items-center gap-2 px-5 pt-1 pb-4">
    {#if decision !== "declined"}
      <Button
        onclick={approve}
        variant={decision === "waiting" ? "default" : "outline"}
        class={decision === "waiting" ? "brand-action" : ""}
      >
        {decision === "waiting" ? "Send to Tomi" : "Approve again"}
      </Button>
    {/if}
    <Button onclick={declineOrReset} variant="outline">
      {decision === "waiting" ? "Don’t send" : "Start over"}
    </Button>
    <span class="flex-1"></span>
    {#if decision === "waiting"}
      <span class="text-xs text-muted-foreground">Never expires</span>
    {/if}
  </div>

  <p
    class="flex min-h-16 items-center border-t bg-muted/50 px-5 py-3 text-[13px] leading-normal"
    aria-live="polite"
  >
    {#if decision === "waiting"}
      <span>Randal asks because of your rule: messages to Tomi ask first.</span>
    {:else if decision === "declined"}
      <span>Nothing went out. The activity records that you declined.</span>
    {:else if approvals === 1}
      <span>Sent once. The activity records who approved it, and the rule that asked.</span>
    {:else}
      <span
        >Still sent once. You approved it {approvals} times, and the message went out the first time only.</span
      >
    {/if}
  </p>
</div>
