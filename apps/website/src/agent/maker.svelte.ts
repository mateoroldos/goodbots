import { shuffled } from "@goodbots/face/choices";
import { drawingOf } from "@goodbots/face/layers";
import { startingName } from "@goodbots/face/starting-names";
import { yours } from "./yours.svelte.ts";

// Slows down like a reel, about half a second in all.
const beats = [45, 50, 60, 75, 95, 125];

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** A name the visitor typed stays when the face is shuffled. */
let isNamed = false;

/** Its parts are fetched before it shows, so a face never appears half drawn. */
const ready = (next: typeof yours.face) =>
  Promise.all(
    drawingOf(next).images.map(async ({ href }) => {
      const image = new Image();
      image.src = href;

      // One that can't be fetched leaves its part out, and the rest still shows.
      await image.decode().catch(() => undefined);
    }),
  );

export class Maker {
  /** The face on show while faces go by; the page keeps the last one until the next lands. */
  #passing = $state<typeof yours.face>();
  #next = $state<typeof yours.face>();

  landed = $state(0);

  readonly face = $derived(this.#passing ?? yours.face);

  /** Goes straight to the face that will land: a large surface must not flash through every color on the way. */
  readonly background = $derived((this.#next ?? yours.face).background);

  shuffle = async () => {
    if (this.#passing) {
      return;
    }

    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const passing = isStill ? [] : beats.map(() => shuffled());
    const last = shuffled();

    this.#passing = yours.face;
    await Promise.all([...passing, last].map(ready));
    this.#next = last;

    for (const [index, next] of passing.entries()) {
      this.#passing = next;
      await wait(beats[index] ?? 100);
    }

    yours.face = last;

    if (!isNamed) {
      yours.name = startingName([{ id: "", name: yours.name }]);
    }

    this.#passing = undefined;
    this.#next = undefined;
    this.landed += 1;
  };

  type = (event: Event & { currentTarget: HTMLInputElement }) => {
    // Only letters, digits and spaces: a name goes into a prompt.
    const clean = event.currentTarget.value.replaceAll(/[^\p{L}\p{M}\p{N} ]/gu, "");

    event.currentTarget.value = clean;
    yours.name = clean;
    isNamed = clean.trim() !== "";
  };
}
