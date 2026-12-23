<script lang="ts">
  import type { Face } from "@goodbots/domain/face";
  import { backgrounds, skins, tees } from "@goodbots/domain/face";
  import { Button } from "@goodbots/ui/ui/button";
  import { DialogClose, DialogTitle } from "@goodbots/ui/ui/dialog";
  import { Tabs, TabsContent, TabsList, TabsTrigger } from "@goodbots/ui/ui/tabs";
  import { choicesOf, inWords, parts, shuffled, wordFor } from "#lib/agents/face-choices.ts";
  import { colorOf } from "#lib/agents/face-layers.ts";
  import FaceDrawing from "#lib/agents/FaceDrawing.svelte";
  import Swatches from "#lib/agents/Swatches.svelte";

  /** `start` is the face it opens on; `onuse` runs with the one you settle on. */
  let { start, onuse }: { start: Face; onuse: (face: Face) => void } = $props();

  const id = $props.id();

  const four = () => Array.from({ length: 4 }, shuffled);

  let face = $derived(start);
  let others = $state.raw(four());

  function shuffle() {
    face = shuffled();
    others = four();
  }
</script>

<div class="grid gap-6 sm:grid-cols-[15rem_1fr] sm:gap-7">
  <DialogTitle class="sr-only">Choose a face</DialogTitle>

  <div class="flex flex-col gap-3 max-sm:grid max-sm:grid-cols-[7rem_1fr] max-sm:gap-x-4">
    <FaceDrawing
      {face}
      class="aspect-square size-auto w-full rounded-xl max-sm:row-span-2 sm:[image-rendering:pixelated]"
    />
    <p role="status" class="sr-only">{inWords(face)}</p>
    <Button variant="outline" class="max-sm:h-11" onclick={shuffle}>Shuffle</Button>
    <div class="grid grid-cols-4 gap-2">
      {#each others as other, index (index)}
        <button
          type="button"
          aria-label="Take this one: {inWords(other)}"
          class="grid cursor-pointer rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onclick={() => (face = other)}
        >
          <FaceDrawing face={other} class="aspect-square size-auto w-full rounded-lg" />
        </button>
      {/each}
    </div>
  </div>

  <div class="flex min-w-0 flex-col gap-4">
    <Tabs value="head" class="gap-4">
      <TabsList class="-ml-2 bg-transparent p-0 max-sm:h-11!" aria-label="Part">
        {#each parts as part (part)}
          <TabsTrigger
            value={part}
            class="h-full px-2.5 font-normal capitalize data-active:bg-muted data-active:font-medium data-active:shadow-none! dark:data-active:border-transparent dark:data-active:bg-muted"
            >{part}</TabsTrigger
          >
        {/each}
      </TabsList>
      {#each parts as part (part)}
        <!-- As tall as two rows of five, so choosing another part moves nothing under it. -->
        <TabsContent value={part} tabindex={-1} class="aspect-5/2">
          <div role="radiogroup" aria-label={part} class="grid grid-cols-5 gap-3 max-sm:gap-2">
            {#each choicesOf[part](face) as choice (wordFor(choice, part))}
              <label class="cursor-pointer">
                <input
                  type="radio"
                  name="{id}-{part}"
                  checked={choice[part] === face[part]}
                  aria-label={wordFor(choice, part)}
                  class="peer sr-only"
                  onchange={() => (face = choice)}
                />
                <FaceDrawing
                  face={choice}
                  class="aspect-square size-auto w-full rounded-lg ring-foreground ring-offset-2 ring-offset-popover outline-2 outline-offset-6 outline-transparent peer-checked:ring-2 peer-focus-visible:outline-ring/50"
                />
              </label>
            {/each}
          </div>
        </TabsContent>
      {/each}
    </Tabs>

    <div class="grid gap-3 max-sm:gap-1">
      <Swatches
        title="Skin"
        colors={skins[face.kind]}
        css={colorOf.skin}
        value={face.skin}
        onchoose={(skin) => (face = { ...face, skin })}
      />
      <Swatches
        title="Background"
        colors={backgrounds}
        css={colorOf.background}
        value={face.background}
        onchoose={(background) => (face = { ...face, background })}
      />
      <!-- Clothes cover the tee: its colors go, and their place stays. -->
      <div class={{ invisible: face.clothes !== undefined }}>
        <Swatches
          title="Tee"
          colors={tees}
          css={colorOf.tee}
          value={face.tee}
          onchoose={(tee) => (face = { ...face, tee })}
        />
      </div>
    </div>

    <div class="mt-auto flex justify-end gap-2 pt-2 max-sm:grid max-sm:grid-cols-2">
      <DialogClose>
        {#snippet child({ props })}
          <Button variant="outline" class="max-sm:h-11" {...props}>Cancel</Button>
        {/snippet}
      </DialogClose>
      <Button class="max-sm:h-11" onclick={() => onuse(face)}>Use this face</Button>
    </div>
  </div>
</div>
