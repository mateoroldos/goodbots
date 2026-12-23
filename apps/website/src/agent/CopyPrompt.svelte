<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";
  import CopyIcon from "phosphor-svelte/lib/CopyIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@goodbots/ui/ui/dialog";
  import FaceDrawing from "@goodbots/face/FaceDrawing.svelte";
  import { nameOf, promptOf } from "./prompt.ts";
  import { yours } from "./yours.svelte.ts";

  let { class: className }: { class?: string } = $props();

  let isOpen = $state(false);
  let isCopied = $state(false);
  let button = $state<HTMLElement | null>(null);
  let isAgain = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const name = $derived(nameOf(yours.name));
  const prompt = $derived(promptOf(yours));

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      isCopied = true;
    } catch {
      isCopied = false;
    }
  }

  async function start() {
    await copy();
    isAgain = false;
    isOpen = true;
  }

  async function again() {
    await copy();
    isAgain = isCopied;
    clearTimeout(timer);
    timer = setTimeout(() => (isAgain = false), 2000);
  }
</script>

<Button
  onclick={start}
  size="lg"
  aria-haspopup="dialog"
  class={[
    "h-auto min-h-11 max-w-full px-4 py-2 text-[15px] whitespace-normal transition-transform duration-150 ease-out active:scale-[0.97]",
    className,
  ]}
>
  <CopyIcon aria-hidden="true" /><span class="min-w-0 text-balance wrap-anywhere"
    >Copy prompt to create {name}</span
  >
</Button>

<Dialog bind:open={isOpen}>
  <DialogContent
    onOpenAutoFocus={(event) => {
      event.preventDefault();
      button?.focus();
    }}
    class="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-5 p-6 ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:data-closed:zoom-out-100 motion-reduce:data-open:zoom-in-100 max-sm:p-4 sm:max-w-160"
  >
    <div class="flex items-center gap-4 pr-8">
      <FaceDrawing face={yours.face} class="size-16 rounded-xl" />
      <div class="grid min-w-0 gap-1">
        <DialogTitle class="font-serif text-2xl leading-tight font-normal tracking-[-0.01em]">
          {isCopied ? "Copied. Now paste it." : "Copy this prompt."}
        </DialogTitle>
        <DialogDescription class="text-[15px] text-pretty">
          Paste it into Claude Code, Codex, opencode or pi. It sets up goodbots and {name}, and asks
          before it installs anything.
        </DialogDescription>
      </div>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre
      tabindex="0"
      aria-label="The prompt"
      class="min-h-32 overflow-y-auto rounded-lg border bg-muted/60 p-4 font-mono text-[12.5px] leading-[1.65] whitespace-pre-wrap wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{prompt}</pre>
    <div class="flex justify-end">
      <Button
        bind:ref={button}
        onclick={again}
        variant={isCopied ? "outline" : "default"}
        size="lg"
        class="max-sm:h-11 max-sm:w-full"
      >
        <span class="grid *:col-start-1 *:row-start-1">
          <span data-swap class={["flex items-center justify-center gap-2", isAgain && "invisible"]}
            ><CopyIcon aria-hidden="true" />{isCopied ? "Copy again" : "Copy"}</span
          >
          <span
            data-swap
            class={["flex items-center justify-center gap-2", !isAgain && "invisible"]}
            ><CheckIcon aria-hidden="true" />Copied</span
          >
        </span>
      </Button>
      <span role="status" class="sr-only">{isAgain ? "Copied" : ""}</span>
    </div>
  </DialogContent>
</Dialog>
