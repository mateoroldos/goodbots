<script lang="ts">
  import WarningIcon from "phosphor-svelte/lib/WarningIcon";
  import ProblemText from "#lib/tools/ProblemText.svelte";

  interface Props {
    lines: ReadonlyArray<{ readonly line: number | undefined; readonly message: string }>;
  }

  let { lines }: Props = $props();
</script>

<!-- The box is there while nothing is wrong, since a screen reader hears only what changes in a box it knows. -->
<div role="status" class={["grid gap-2 text-sm", lines.length === 0 && "sr-only"]}>
  {#each lines as { line, message } (`${line} ${message}`)}
    <p class="flex gap-2">
      <WarningIcon aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-destructive" />
      <span class="min-w-0 wrap-anywhere">
        goodbots can't use {line === undefined ? "" : `line ${line} of `}<span
          class="font-mono text-xs">goodbots.yaml</span
        >: <ProblemText why={message} fix={undefined} />
      </span>
    </p>
  {/each}
</div>
