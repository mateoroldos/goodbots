import { countWords } from "#lib/text/count-words.ts";

/** How many things need you, in words up to ten. */
export const needsYou = (count: number) => {
  if (count === 0) {
    return "Nothing needs you";
  }

  return `${countWords(count)} ${count === 1 ? "thing needs" : "things need"} you`;
};
