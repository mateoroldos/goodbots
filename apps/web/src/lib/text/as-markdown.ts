/** Text an agent or a stranger wrote, put in Markdown so that it shows as it is and none of it is markup. */

/** `text` in one line, among other words. */
export const plain = (text: string) =>
  text.replaceAll(/\s*[\r\n]\s*/g, " ").replaceAll(/[!-/:-@[-`{-~]/g, String.raw`\$&`);

const longestRun = (text: string) =>
  Math.max(0, ...Array.from(text.matchAll(/`+/g), ([run]) => run.length));

/** `text` in one line, to read character by character. */
export const code = (whole: string) => {
  // A blank line would end the code, and what follows it would be markup.
  const text = whole.replaceAll("\r", String.raw`\r`).replaceAll("\n", String.raw`\n`);
  const ticks = "`".repeat(longestRun(text) + 1);

  // Markdown takes one space off each end when both have one, and a tick there would join the others.
  return /^[ `]|[ `]$/.test(text) ? `${ticks} ${text} ${ticks}` : `${ticks}${text}${ticks}`;
};

const linesIn = (text: string) => text.split(/\r?\n/);

/** `text` as the lines of a quote, broken where it is. */
export const quoted = (text: string): ReadonlyArray<string> =>
  linesIn(text).map((line, at, all) => {
    const next = all[at + 1];
    // A line that starts with spaces would be code.
    const shown = plain(line.trimEnd()).replace(/^[ \t]+/, (space) => " ".repeat(space.length));

    if (shown === "") {
      return ">";
    }

    return next === undefined || next.trim() === "" ? `> ${shown}` : `> ${shown}\\`;
  });

/** `lines` as one item of a list. */
export const item = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
  lines.map((line, at) => {
    if (line === "") {
      return line;
    }

    return at === 0 ? `- ${line}` : `  ${line}`;
  });
