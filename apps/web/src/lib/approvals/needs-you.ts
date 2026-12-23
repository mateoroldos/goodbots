/** How many things need you, in words. */
export const needsYou = (count: number) => {
  if (count === 0) {
    return "Nothing needs you";
  }

  return count === 1 ? "One thing needs you" : `${count} things need you`;
};
