<script lang="ts">
  import CaretLeftIcon from "phosphor-svelte/lib/CaretLeftIcon";
  import { Button } from "@goodbots/ui/ui/button";

  let { href, to }: { href: string; to: string } = $props();
</script>

<!-- The way back on a phone, where a page under another one has no menu. -->
<Button {href} variant="ghost" size="icon" class="size-11 md:hidden" aria-label="Back to {to}"
  ><CaretLeftIcon aria-hidden="true" class="size-5" /></Button
>
