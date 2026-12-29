/**
 * The files of a paste, or none when it is its words you mean: a table copied from a spreadsheet brings a picture of
 * itself too. Some systems give a copied file's name as its words.
 */
export const pastedFiles = (pasted: {
  readonly files: Iterable<File>;
  getData(type: string): string;
}) => {
  const all = [...pasted.files];
  const words = pasted.getData("text/plain");

  return words === "" || all.some(({ name }) => name === words) ? all : [];
};
