/**
 * How often agents went ahead today without asking you, as a sentence: "Randal went ahead 14 times without asking today". Its
 * subject is apart, as an agent's name can be written right to left.
 */
export const unaskedToday = ({
  count,
  who,
}: {
  readonly count: number;
  readonly who: ReadonlyArray<string>;
}) => {
  const [first, ...others] = who;

  if (first === undefined) {
    return { subject: "No agent", rest: "went ahead without asking today" };
  }

  return {
    subject: others.length === 0 ? first : `${who.length} agents`,
    rest: `went ahead ${count === 1 ? "once" : `${count} times`} without asking today`,
  };
};
