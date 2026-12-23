import type { Yours } from "./prompt.ts";

/** The visitor's agent: every picture on the page draws this one. */
export const yours = $state<Yours>({
  name: "Moxie",
  instructions: "Help me plan trips and keep my projects moving. Be brief.",
  face: {
    kind: "alien",
    head: "afro",
    face: "handlebar",
    clothes: "hoodie",
    skin: "lime",
    tee: "grey",
    background: "cream",
  },
});
