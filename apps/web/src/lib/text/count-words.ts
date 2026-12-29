const words = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** A count that starts a sentence, in words up to ten. */
export const countWords = (count: number) => words[count - 1] ?? `${count}`;
