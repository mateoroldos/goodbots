<script lang="ts">
  import CheckIcon from "phosphor-svelte/lib/CheckIcon";

  let { who, said }: { who: string; said: string } = $props();
</script>

<!-- What the check brought back: the proof that a model answers. -->
<p class="flex items-baseline gap-2 text-sm">
  <CheckIcon aria-hidden="true" class="size-3.5 shrink-0 translate-y-0.5 text-success" />
  <span class="line-clamp-2 min-w-0 wrap-anywhere"
    >{who} answered <q class="font-serif text-base">{said}</q></span
  >
</p>
