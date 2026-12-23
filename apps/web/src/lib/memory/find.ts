/** `text` without its accents and capitals, so "cordoba" finds Córdoba. */
const plain = (text: string) => text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();

/** The memories that hold every one of `words`, in any order. All of them without words. */
export const matching = <Memory extends { readonly text: string }>(
  memories: ReadonlyArray<Memory>,
  words: string,
): ReadonlyArray<Memory> => {
  const wanted = plain(words).trim().split(/\s+/);

  return memories.filter(({ text }) => {
    const said = plain(text);

    return wanted.every((word) => said.includes(word));
  });
};
