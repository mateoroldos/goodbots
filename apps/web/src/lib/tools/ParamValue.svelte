<script lang="ts">
  import type { Shown } from "#lib/tools/params.ts";
  import AgentText from "#lib/text/AgentText.svelte";
  import { runs } from "#lib/tools/about.ts";
  import ParamValue from "#lib/tools/ParamValue.svelte";

  interface Props {
    value: Shown;
    /** It is inside another param. */
    isNested?: boolean;
    /** Its name says that it runs, so it isn't prose. */
    isRun?: boolean;
  }

  let { value, isNested = false, isRun = false }: Props = $props();

  /** Whether it is a text of many lines, as a mail is. */
  const isLetter = (one: Shown) => one.kind === "text" && one.text.includes("\n");

  /** Whether a param's name has its value beside it: one inside another, that holds others or has lines, needs the width. */
  const isBeside = (one: Shown) =>
    !isNested && one.kind !== "fields" && one.kind !== "list" && !isLetter(one);
</script>

{#if value.kind === "text"}
  <p
    class={[
      "wrap-anywhere whitespace-pre-wrap",
      isLetter(value) && !isRun ? "font-serif text-base leading-snug" : "tabular-nums",
    ]}
  >
    <AgentText text={value.text} />
  </p>
{:else if value.kind === "nothing"}
  <p class="text-muted-foreground">{value.text}</p>
{:else if value.kind === "json"}
  <pre class="font-mono text-xs wrap-anywhere whitespace-pre-wrap"><bdo dir="ltr">{value.text}</bdo
    ></pre>
{:else if value.kind === "list"}
  <ol class="grid list-decimal gap-1 pl-5 marker:text-muted-foreground marker:tabular-nums">
    {#each value.items as item, index (index)}
      <li><ParamValue value={item} isNested {isRun} /></li>
    {/each}
  </ol>
{:else}
  <!-- A name sits above its value, or beside it where there is room for both. -->
  <dl class={["grid gap-2.5", !isNested && "sm:gap-1.5"]}>
    {#each value.fields as field, index (index)}
      <div class={["grid gap-x-4", isBeside(field.value) && "sm:grid-cols-[7rem_minmax(0,1fr)]"]}>
        <dt class="wrap-anywhere text-muted-foreground"><AgentText text={field.label} /></dt>
        <dd class={["min-w-0", field.value.kind === "fields" && "mt-1.5 pl-4"]}>
          <ParamValue value={field.value} isNested isRun={runs.test(field.label)} />
        </dd>
      </div>
    {/each}
  </dl>
{/if}
