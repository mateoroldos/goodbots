<script lang="ts">
  import { GOODBOTS_COMMAND_PREFIX } from "$app/env/public";
  import { Button } from "@goodbots/ui/ui/button";

  interface Props {
    /** One to run where goodbots runs, as it is without a container. */
    command: string;
  }

  let { command }: Props = $props();

  const line = $derived(`${GOODBOTS_COMMAND_PREFIX} ${command}`.trim());

  let code = $state<HTMLElement>();
  let copied = $state<"" | "Copied" | "Selected. Copy it with your keyboard.">("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(line);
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
      >{line}</code
    >
    <Button
      variant="ghost"
      size="sm"
      class="text-muted-foreground max-sm:h-11"
      aria-label="Copy {line}"
      onclick={copy}>Copy</Button
    >
  </div>
  <p role="status" class="text-right text-xs text-muted-foreground empty:hidden">{copied}</p>
</div>
