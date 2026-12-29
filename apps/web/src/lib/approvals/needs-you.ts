const words = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** How many things need you, in words up to ten. */
export const needsYou = (count: number) => {
  if (count === 0) {
    return "Nothing needs you";
  }

  return count === 1 ? "One thing needs you" : `${words[count - 2] ?? count} things need you`;
};
