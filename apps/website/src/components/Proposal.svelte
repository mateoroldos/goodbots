<script lang="ts">
  import { tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  interface Props {
    avatar: string;
  }

  type Kind = "same" | "removed" | "added";

  type Line = { kind: Kind; text: string };

  type State = "proposed" | "accepted" | "discarded";

  const { avatar }: Props = $props();

  const diff: Array<Line> = [
    { kind: "same", text: "With friends, never commit money without an OK." },
    { kind: "removed", text: "If something is unclear, ask the person." },
    { kind: "added", text: "If the doubt is small, decide and say so." },
    { kind: "added", text: "If it changes money or dates, ask." },
    { kind: "same", text: "Before sending something new, prepare it as a draft." },
  ];

  const sign = { same: "", removed: "−", added: "+" };
  const spoken = { same: "", removed: "Removed: ", added: "Added: " };

  const tone = {
    same: "text-muted-foreground",
    removed: "diff-removed",
    added: "diff-added",
  };

  let current = $state<State>("proposed");
  let primary = $state<HTMLElement | null>(null);

  // Proposed shows the diff. Once decided, the file reads as the version the agent now follows.
  const lines = $derived.by((): Array<Line> => {
    if (current === "proposed") {
      return diff;
    }

    const kept = current === "accepted" ? "added" : "removed";

    return diff.flatMap((line) =>
      line.kind === "same" || line.kind === kept ? [{ ...line, kind: "same" }] : [],
    );
  });

  const firstNumber = 4;

  // In the diff a removed line and the line that replaces it share a number, as in the original.
  const numbers = $derived(
    current === "proposed" ? [4, 5, 5, 6, 7] : lines.map((_, index) => firstNumber + index),
  );

  const primaryLabel = $derived(
    { proposed: "Accept change", accepted: "Go back to v4", discarded: "See the proposal again" }[
      current
    ],
  );

  const next: Record<State, State> = {
    proposed: "accepted",
    accepted: "discarded",
    discarded: "proposed",
  };

  function advance() {
    current = next[current];
  }

  // Discard removes itself, so focus moves to the button that remains.
  async function discard() {
    current = "discarded";

    await tick();

    primary?.focus();
  }
</script>

<div class="surface">
  <div class="flex items-center gap-2.5 border-b bg-muted px-3.5 py-2.5 text-xs">
    <img
      src={avatar}
      alt=""
      width="18"
      height="18"
      loading="lazy"
      decoding="async"
      class="size-4.5 rounded-[5px] [image-rendering:pixelated]"
    />
    <span class="font-mono">randal/instructions.md</span>
    {#if current === "proposed"}
      <span class="diff-added-text font-mono"
        ><span class="sr-only">2 lines added,</span><span aria-hidden="true">+2</span></span
      >
      <span class="diff-removed-text font-mono"
        ><span class="sr-only">1 removed</span><span aria-hidden="true">−1</span></span
      >
    {/if}
    <span class="flex-1"></span>
    <span class="text-muted-foreground">
      {#if current === "proposed"}
        <span class="sr-only">version 4 to version 5</span><span aria-hidden="true">v4 → v5</span>
      {:else}
        {current === "accepted" ? "v5" : "v4"}
      {/if}
    </span>
  </div>

  <div class="min-h-[7.25rem] font-mono text-[12.5px] leading-[1.8]">
    {#each lines as line, index (line.text)}
      <div class={["grid grid-cols-[36px_20px_1fr] py-px pr-4", tone[line.kind]]}>
        <span class="pr-2.5 text-right" aria-hidden="true">{numbers[index]}</span>
        <span aria-hidden="true">{sign[line.kind]}</span>
        <span class="min-w-0 text-pretty"
          ><span class="sr-only">{spoken[line.kind]}</span>{line.text}</span
        >
      </div>
    {/each}
  </div>

  <div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-3.5 py-2.5">
    <Button
      bind:ref={primary}
      onclick={advance}
      variant={current === "proposed" ? "default" : "outline"}
      class={current === "proposed" ? "brand-action" : ""}
    >
      {primaryLabel}
    </Button>
    {#if current === "proposed"}
      <Button onclick={discard} variant="outline">Discard</Button>
    {/if}
    <p class="text-[13px] text-muted-foreground" aria-live="polite">
      {#if current === "accepted"}
        Accepted. Randal follows v5 now.
      {:else if current === "discarded"}
        Randal follows v4. Nothing else changed.
      {/if}
    </p>
  </div>
</div>
