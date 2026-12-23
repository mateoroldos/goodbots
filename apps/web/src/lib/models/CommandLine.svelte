<script lang="ts">
  import { Button } from "@goodbots/ui/ui/button";

  let { command }: { command: string } = $props();

  let code = $state<HTMLElement>();
  let copied = $state<"" | "Copied" | "Selected. Copy it with your keyboard.">("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      copied = "Copied";
    } catch {
      // A page that isn't on this machine or https can't write to the clipboard, so the command is selected instead.
      if (code) {
        getSelection()?.selectAllChildren(code);
      }

      copied = "Selected. Copy it with your keyboard.";
    }
  }
</script>

<div class="grid grid-cols-1 gap-1">
  <div class="flex min-h-10 items-center gap-2.5 rounded-lg bg-muted py-1 pr-1.5 pl-3.5">
    <code bind:this={code} class="min-w-0 flex-1 font-mono text-xs leading-relaxed wrap-anywhere"
      >{command}</code
    >
    <Button
      variant="ghost"
      size="sm"
      class="text-muted-foreground max-sm:h-11"
      aria-label="Copy {command}"
      onclick={copy}>Copy</Button
    >
  </div>
  <p role="status" class="text-right text-xs text-muted-foreground empty:hidden">{copied}</p>
</div>
