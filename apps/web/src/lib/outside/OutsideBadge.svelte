<script lang="ts">
  import GlobeIcon from "phosphor-svelte/lib/GlobeIcon";
  import { Tooltip, TooltipContent, TooltipTrigger } from "@goodbots/ui/ui/tooltip";
  import type { OutsideView } from "#lib/outside/outside-view.ts";

  let { outside }: { outside: OutsideView } = $props();

  let isOpen = $state(false);
</script>

<!-- Amber marks what outside text may be behind, wherever it shows. A press opens it too, as a touch screen has no hover. -->
<Tooltip bind:open={isOpen} disableCloseOnTriggerClick>
  <TooltipTrigger
    type="button"
    class="inline-flex max-w-full min-w-0 cursor-help items-center gap-1.5 rounded-full bg-outside px-2 py-0.5 text-left text-xs font-medium text-outside-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-6"
    onclick={() => (isOpen = true)}
  >
    <GlobeIcon aria-hidden="true" class="size-3 shrink-0" /><span class="sr-only"
      >From outside goodbots:</span
    ><span class="max-w-40 truncate">{outside.label}</span>
  </TooltipTrigger>
  <TooltipContent side="bottom" sideOffset={6} class="text-left leading-normal"
    >{outside.why}</TooltipContent
  >
</Tooltip>
