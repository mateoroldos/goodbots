/** Names to start a new agent with: short, easy to say, and with letters its file can take. */
const names = [
  "Ada",
  "Biscuit",
  "Bix",
  "Dot",
  "Fig",
  "Gus",
  "Hal",
  "Juno",
  "Kiki",
  "Lou",
  "Milo",
  "Moxie",
  "Nell",
  "Otis",
  "Pip",
  "Remy",
  "Sol",
  "Taz",
  "Uma",
  "Vera",
  "Wren",
  "Yuki",
  "Ziggy",
  "Zuzu",
] as const;

/** One of the names that no agent has yet, by chance; empty once each is taken. */
export const startingName = (
  agents: ReadonlyArray<{ readonly id: string; readonly name: string }>,
) => {
  const taken = new Set(agents.flatMap(({ id, name }) => [id, name.toLowerCase()]));
  const free = names.filter((name) => !taken.has(name.toLowerCase()));

  return free[Math.floor(Math.random() * free.length)] ?? "";
};
