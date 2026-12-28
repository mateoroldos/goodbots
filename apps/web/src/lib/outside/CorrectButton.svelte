<script lang="ts">
  import { action } from "#lib/action.svelte.ts";
  import WorkButton from "#lib/page/WorkButton.svelte";

  interface Props {
    /** What it is about, for a screen reader. */
    text: string;
    /** You said so, and can take it back. */
    isChecked: boolean;
    /** Says that it is correct, or takes that back. */
    onpress: (isCorrect: boolean) => Promise<void>;
  }

  let { text, isChecked, onpress }: Props = $props();

  const changing = action(() => onpress(!isChecked));
</script>

<!-- One button for both, so the keyboard stays on it. -->
<WorkButton
  variant={isChecked ? "ghost" : "outline"}
  size="sm"
  class={["max-sm:h-11", isChecked && "text-muted-foreground"]}
  aria-label="{isChecked ? 'Undo “It’s correct”' : 'It’s correct'}: {text}"
  isWorking={changing.isWorking}
  onclick={changing.run}>{isChecked ? "Undo" : "It’s correct"}</WorkButton
>
{#if changing.failure !== undefined}
  <p
    role="alert"
    class="order-last w-full pb-1 text-sm text-destructive in-data-marked:text-foreground"
  >
    {changing.failure}
  </p>
{/if}
