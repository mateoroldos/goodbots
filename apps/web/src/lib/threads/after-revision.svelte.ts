/** A thread's place in the changes of one run of goodbots. */
interface Revision {
  readonly run: string;
  readonly count: number;
}

/**
 * Keeps a thread current: calls `readAgain` when `followed` is past the revision the page `holds`, once for each
 * step from one to the other, not once per draft tick. After a restart the counts start over in a new run, so a
 * different run counts as newer too. What the page holds can go back: the answer to a message you sent, read before
 * the agent began, can arrive after a later read. Then it reads again.
 */
export const afterRevision = (
  followed: () => Revision,
  holds: () => Revision,
  readAgain: () => void,
) => {
  let asked: string | undefined;

  $effect(() => {
    const latest = followed();
    const held = holds();

    const step =
      latest.run !== held.run || latest.count > held.count
        ? `${held.run}/${held.count} to ${latest.run}/${latest.count}`
        : undefined;

    if (step !== undefined && step !== asked) {
      readAgain();
    }

    asked = step;
  });
};
