<script lang="ts">
  import type { Outcome } from "#lib/schedules/run-outcome.ts";

  let { outcome }: { outcome: Pick<Outcome, "kind" | "word"> } = $props();

  const tones = {
    good: "text-success",
    you: "text-brand",
    bad: "text-destructive",
    quiet: "text-muted-foreground",
  };
</script>

<span class={["inline-flex shrink-0 items-baseline gap-2 font-medium", tones[outcome.kind]]}
  ><span aria-hidden="true" class="size-1.5 self-center rounded-full bg-current"
  ></span>{outcome.word}</span
>
