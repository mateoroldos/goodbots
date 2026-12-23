<script lang="ts">
  import { cn } from "@goodbots/ui/utils.js";
  import { initialOf } from "#lib/agents/agent-name.ts";

  interface Props {
    /** The agent's name, or its id once no file has it. */
    name: string;
    class?: string;
  }

  let { name, class: className }: Props = $props();
</script>

<!-- An agent's first letter, or its emoji, standing in for its face. The name is always beside it. -->
<span
  aria-hidden="true"
  class={cn(
    "grid size-4 shrink-0 place-items-center rounded-[4px] bg-foreground/75 text-[9px] font-semibold text-background",
    className,
  )}>{initialOf(name)}</span
>
