<script lang="ts">
  import GitBranchIcon from "phosphor-svelte/lib/GitBranchIcon";
  import FaceDrawing from "@goodbots/face/FaceDrawing.svelte";
  import { nameOf } from "../agent/prompt.ts";
  import { yours } from "../agent/yours.svelte.ts";

  let suggests = $state(true);

  const name = $derived(nameOf(yours.name));

  const row =
    "relative pb-6 pl-7 before:absolute before:top-2 before:-bottom-2 before:left-1 before:border-l before:border-border last:pb-0 last:before:hidden";

  const dot = "absolute top-1.5 left-0 z-10 size-2.25 rounded-full border";

  const diff = "mt-3 rounded-lg bg-muted px-4 py-3 font-serif text-[17px] leading-relaxed";

  const button = "flex h-8 items-center rounded-lg px-3 text-sm font-medium";
</script>

<div class="surface screen p-5 sm:p-7">
  <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
    <p class="flex items-center gap-2.5 font-serif text-2xl tracking-[-0.01em]">
      <GitBranchIcon class="size-5" />Versions of {name}
    </p>
    <button
      type="button"
      role="switch"
      aria-checked={suggests}
      onclick={() => (suggests = !suggests)}
      class="flex h-8 cursor-pointer items-center gap-2 rounded-full border pr-1.5 pl-3 text-[13px] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-sm:h-11"
    >
      Suggests changes
      <span
        class={[
          "flex h-5 w-8.5 items-center rounded-full p-0.5 transition-colors duration-150",
          suggests ? "bg-success" : "bg-muted-foreground/40",
        ]}
      >
        <span
          class={[
            "size-4 rounded-full bg-white transition-transform duration-150 ease-out motion-reduce:transition-none",
            suggests && "translate-x-3.5",
          ]}
        ></span>
      </span>
    </button>
  </div>

  <!-- The suggestion keeps its place while suggestions are off, so nothing under it moves. -->
  <ul class="mt-6 text-[15px]">
    <li class={row}>
      <span
        class={[
          dot,
          suggests ? "border-brand bg-brand" : "border-muted-foreground/50 bg-background",
        ]}
      ></span>
      <div class="grid *:col-start-1 *:row-start-1">
        <div data-swap class={[!suggests && "invisible"]}>
          <p class="flex items-center justify-between gap-4">
            <span class="flex items-center gap-2"
              ><FaceDrawing face={yours.face} class="size-5 rounded-md" />{name} suggests a change</span
            ><span class="shrink-0 text-xs font-medium text-brand">Coming next</span>
          </p>
          <p class={diff}>
            Compare <span class="bg-destructive/15 text-muted-foreground line-through"
              >every option.</span
            >
            <span class="bg-success/15 underline decoration-success/60"
              >three options, cheapest first.</span
            >
          </p>
          <p class="mt-3 flex gap-2">
            <span class="{button} bg-primary text-primary-foreground">Accept</span><span
              class="{button} border">Decline</span
            >
          </p>
        </div>
        <p data-swap class={["text-muted-foreground", suggests && "invisible"]}>
          Suggestions are off. Only you change {name}.
        </p>
      </div>
    </li>
    <li class={row}>
      <span class={[dot, "border-foreground bg-foreground"]}></span>
      <p class="flex items-baseline justify-between gap-4">
        <span>Edited by you</span><span class="text-xs font-medium text-success">In use</span>
      </p>
      <p class="text-xs text-muted-foreground">Today, 10:12</p>
      <p class={diff}>
        Answer in <span class="bg-destructive/15 text-muted-foreground line-through"
          >a few sentences.</span
        > <span class="bg-success/15 underline decoration-success/60">one line, always.</span>
      </p>
    </li>
    <li class={row}>
      <span class={[dot, "border-muted-foreground/50 bg-background"]}></span>
      <div class="flex items-center justify-between gap-4">
        <div>
          <p>Created by you</p>
          <p class="text-xs text-muted-foreground">Monday, 9:05</p>
        </div>
        <span class="{button} border">Restore</span>
      </div>
    </li>
  </ul>
</div>
