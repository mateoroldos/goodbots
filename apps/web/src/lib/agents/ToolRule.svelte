<script lang="ts">
  import type { RuleChange } from "@goodbots/domain/rule";
  import { Rule } from "@goodbots/domain/rule";
  import { Button } from "@goodbots/ui/ui/button";
  import { NativeSelect, NativeSelectOption } from "@goodbots/ui/ui/native-select";
  import { lineWords, ruleWords } from "#lib/agents/tool-groups.ts";
  import { attempt } from "#lib/attempt.ts";
  import Failure from "#lib/page/Failure.svelte";

  interface Props {
    tool: {
      readonly name: string;
      /** What it does, in words. */
      readonly does: string;
      readonly rule: Rule;
      /** Whether goodbots.yaml decides, whatever you would choose here. */
      readonly isFixed: boolean;
      /** Its own line in the agent's file. */
      readonly own: Rule | undefined;
      /** The rule it has without that line. */
      readonly inherited: Rule;
    };
    /** Whether it is the one for a whole connection, which shows its caret at rest. */
    isForAll?: boolean;
    /** Saves a change to the line, and throws why when it can't. */
    onchange: (change: RuleChange) => Promise<void>;
  }

  let { tool, isForAll = false, onchange }: Props = $props();

  /** The option that takes the tool's line out. */
  const none = "none";

  /** What you chose last, while it isn't in the file. */
  let chosen = $state.raw<{ readonly to: Rule | undefined }>();

  /** The last change saved here. */
  let last = $state.raw<Pick<RuleChange, "from" | "to">>();

  let failure = $state<string>();
  let isUndone = $state(false);
  let menu = $state<HTMLSelectElement | null>(null);

  const line = $derived(chosen ? chosen.to : tool.own);

  // Not once the file says something else again.
  const undoable = $derived(!chosen && !isUndone && last?.to === tool.own ? last : undefined);

  /** Saves `to`, and then whatever you chose meanwhile, one at a time. Answers whether the file has the last one. */
  async function save(to: Rule | undefined) {
    const isSaving = chosen !== undefined;

    chosen = { to };

    // The save under way goes on with it.
    if (isSaving) {
      return false;
    }

    isUndone = false;
    failure = undefined;

    let held = tool.own;

    while (failure === undefined && chosen.to !== held) {
      const change = { tool: tool.name, from: held, to: chosen.to };

      failure = await attempt(async () => {
        await onchange(change);

        last = change;
        held = change.to;
      }, "Choose it again");
    }

    chosen = undefined;

    return failure === undefined;
  }

  async function undo(to: Rule | undefined) {
    // The button goes, so the keyboard moves to the menu.
    menu?.focus();

    isUndone = await save(to);
  }

  const moves = /^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/;

  /** Whether some browsers change a closed menu on this key: a move, or a letter that jumps to an option. */
  const wouldChange = ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent) =>
    !(ctrlKey || metaKey || altKey) && (moves.test(key) || (key.length === 1 && key !== " "));

  /** Opens the menu instead: passing over "On its own" on the way to another rule would save it. */
  function openFirst(event: KeyboardEvent & { readonly currentTarget: HTMLSelectElement }) {
    if (wouldChange(event) && "showPicker" in event.currentTarget) {
      event.preventDefault();
      event.currentTarget.showPicker();
    }
  }
</script>

{#if tool.isFixed}
  <p class="ml-auto text-muted-foreground">{ruleWords[tool.rule]}</p>
{:else}
  <!-- It takes a line of its own where the tool's words leave it no room. -->
  <div class="ml-auto grid max-w-full shrink-0 justify-items-end">
    <div class="flex max-w-full flex-wrap-reverse items-center justify-end gap-x-1">
      <span role="status" class="sr-only">{undoable ? "Saved" : isUndone ? "Undone" : ""}</span>
      {#if undoable}
        <Button
          variant="ghost"
          size="sm"
          class="text-muted-foreground"
          aria-label="Undo: {tool.does}, {lineWords(undoable.from, tool.inherited)}"
          onclick={() => undo(undoable.from)}>Undo</Button
        >
      {/if}
      <NativeSelect
        bind:ref={menu}
        size="sm"
        aria-label={tool.does}
        class={[
          "max-w-full [&>select]:field-sizing-content",
          // One without a line of its own stays quiet until you point at it: only those set apart look like it.
          line === undefined &&
            "[&:not(:hover,:focus-within)>select]:border-transparent [&:not(:hover,:focus-within)>select]:bg-transparent [&:not(:hover,:focus-within)>select]:text-muted-foreground",
          line === undefined &&
            !isForAll &&
            "[@media(hover:hover)]:[&:not(:hover,:focus-within)>svg]:opacity-0",
        ]}
        bind:value={
          () => line ?? none, (value) => save(Rule.literals.find((rule) => rule === value))
        }
        onkeydown={openFirst}
      >
        {#each Rule.literals as rule (rule)}
          <NativeSelectOption value={rule}>{ruleWords[rule]}</NativeSelectOption>
        {/each}
        <NativeSelectOption value={none}>{lineWords(undefined, tool.inherited)}</NativeSelectOption>
      </NativeSelect>
    </div>
    <Failure why={failure} class="max-w-60 text-right" />
  </div>
{/if}
