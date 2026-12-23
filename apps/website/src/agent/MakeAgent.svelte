<script lang="ts">
  import ShuffleIcon from "phosphor-svelte/lib/ShuffleIcon";
  import { Button } from "@goodbots/ui/ui/button";
  import CopyPrompt from "./CopyPrompt.svelte";
  import { inWords } from "@goodbots/face/choices";
  import { colorOf } from "@goodbots/face/layers";
  import FaceDialog from "./FaceDialog.svelte";
  import FaceDrawing from "@goodbots/face/FaceDrawing.svelte";
  import { Maker } from "./maker.svelte.ts";
  import { nameOf } from "./prompt.ts";
  import { yours } from "./yours.svelte.ts";

  const maker = new Maker();
  const id = $props.id();

  let isEditing = $state(false);

  const press =
    "border-transparent bg-background px-4 text-[15px] text-foreground transition-transform duration-150 ease-out hover:bg-background active:scale-[0.97] dark:border-transparent dark:bg-background dark:hover:bg-background h-11";

  const field = "w-full bg-transparent font-serif outline-none placeholder:text-muted-foreground";

  const line =
    "border-b transition-colors duration-150 focus-within:border-foreground hover:border-foreground/40 focus-within:hover:border-foreground";
</script>

<div
  class="surface screen grid md:grid-cols-[20rem_minmax(0,1fr)] lg:grid-cols-[26rem_minmax(0,1fr)]"
>
  <!-- The face stands on the bottom edge, at three screen pixels to each of its own where there is room. -->
  <div
    style:background-color={colorOf.background(maker.background)}
    class="flex flex-col items-center justify-between gap-5 pt-5 transition-colors duration-400 ease-out motion-reduce:transition-none sm:pt-6"
  >
    <div class="flex gap-2.5">
      <Button
        onclick={maker.shuffle}
        variant="outline"
        size="lg"
        aria-label="Shuffle its face"
        class={press}
      >
        <ShuffleIcon aria-hidden="true" />Shuffle
      </Button>
      <Button
        onclick={() => (isEditing = true)}
        variant="outline"
        size="lg"
        aria-label="Edit its face"
        aria-haspopup="dialog"
        class={press}>Edit</Button
      >
    </div>
    {#key maker.landed}
      <div
        data-lands={maker.landed > 0 || undefined}
        class="aspect-square w-full max-w-72 origin-bottom lg:max-w-96"
      >
        <FaceDrawing
          face={maker.face}
          isBare
          class="size-full rounded-none [image-rendering:pixelated]"
        />
      </div>
    {/key}
    <p class="sr-only" role="status">
      {maker.landed > 0 ? `${nameOf(yours.name)}: ${inWords(yours.face)}` : ""}
    </p>
  </div>

  <div class="flex min-w-0 flex-col gap-8 p-5 sm:p-10 md:max-lg:p-8">
    <div class={line}>
      <label for="{id}-name" class="text-sm text-muted-foreground">Name</label>
      <input
        id="{id}-name"
        value={yours.name}
        oninput={maker.type}
        maxlength={20}
        autocomplete="off"
        spellcheck="false"
        class="{field} pb-3 text-[2.5rem] leading-tight tracking-[-0.02em] sm:text-[3.25rem]"
      />
    </div>
    <div class="flex flex-1 flex-col gap-2 {line}">
      <label for="{id}-instructions" class="text-sm text-muted-foreground">Instructions</label>
      <textarea
        id="{id}-instructions"
        bind:value={yours.instructions}
        maxlength={600}
        placeholder="What is it for? How should it talk to you?"
        class="{field} min-h-36 flex-1 resize-none pb-3 text-[1.375rem] leading-[1.4]"></textarea>
    </div>
    <div class="flex flex-wrap items-center gap-x-5 gap-y-3">
      <CopyPrompt class="max-sm:w-full" />
      <p
        class="text-sm text-balance text-muted-foreground max-sm:w-full max-sm:text-center sm:min-w-44 sm:flex-1"
      >
        Paste it into Claude Code, Codex, opencode or pi.
      </p>
    </div>
  </div>
</div>

<FaceDialog bind:open={isEditing} />
