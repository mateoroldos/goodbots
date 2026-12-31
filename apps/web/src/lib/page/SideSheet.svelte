<script lang="ts">
  import { IsMobile } from "@goodbots/ui/hooks/is-mobile.svelte.js";
  import { Sheet, SheetContent } from "@goodbots/ui/ui/sheet";
  import type { Snippet } from "svelte";

  interface Props {
    open: boolean;
    /** Its title, which takes the focus as it opens: a key still held must not press its first button unseen. */
    title: HTMLElement | null;
    onclose: () => void;
    /** Runs as it closes, to move focus back to the page. */
    onrefocus: () => void;
    children: Snippet;
  }

  let { open, title, onclose, onrefocus, children }: Props = $props();

  const isPhone = new IsMobile();
</script>

<!--
  At the right, or from the foot of a phone. Enters at 200ms and leaves at 150ms, easing out. Reduced motion shows it
  in place. A side's own classes carry its attribute, so what replaces them does too.
-->
<Sheet bind:open={() => open, (isOpen) => !isOpen && onclose()}>
  <SheetContent
    side={isPhone.current ? "bottom" : "right"}
    class="max-md:[&_[data-slot=sheet-close]]:top-1.5 max-md:[&_[data-slot=sheet-close]]:right-1.5 max-md:[&_[data-slot=sheet-close]]:size-11 gap-0 overflow-hidden ease-[cubic-bezier(0.23,1,0.32,1)] data-closed:duration-150 data-open:duration-200 motion-reduce:animate-none! data-[side=bottom]:max-h-[92dvh] data-[side=bottom]:rounded-t-2xl data-[side=right]:inset-y-2.5 data-[side=right]:right-[max(0.625rem,env(safe-area-inset-right))] data-[side=right]:h-auto data-[side=right]:w-110 data-[side=right]:rounded-2xl data-[side=right]:border data-[side=right]:sm:max-w-110"
    onOpenAutoFocus={(event) => {
      event.preventDefault();
      title?.focus();
    }}
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      onrefocus();
    }}
  >
    {@render children()}
  </SheetContent>
</Sheet>
