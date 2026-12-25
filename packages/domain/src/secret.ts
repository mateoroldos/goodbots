import { Schema } from "effect";
import type { Problem } from "./problem.ts";

/** What a shell reads as `text`: sh, bash, zsh and fish, which differ in what a backslash is between single quotes. */
const quoted = (text: string) =>
  `'${text.replaceAll(/['\\]/g, (character) => (character === "'" ? `'"'"'` : String.raw`'"\\"'`))}'`;

/**
 * The command that saves the secret `name` as a file in `folder`, an absolute path, that only you can read. It waits
 * for the value: paste it, then press Enter and Ctrl D.
 */
export const saveCommand = (folder: string, name: string) =>
  `sh -c 'umask 077; mkdir -p "$1"; cat > "$1/$2"' sh ${quoted(folder)} ${name}`;

/** Why goodbots can't use the secret `name`. */
export const SecretFault = Schema.Struct({
  name: Schema.String,
  why: Schema.Literals(["missing", "unreadable", "malformed", "refused"]),
});

export type SecretFault = typeof SecretFault.Type;

/** What is wrong with a secret `of` needs, and what to do about it. Secrets are saved in `folder`, an absolute path. */
export const secretProblem = (of: string, { name, why }: SecretFault, folder: string): Problem => {
  const save = `run \`${saveCommand(folder, name)}\`, paste it, then press Enter and Ctrl D.`;

  const said = {
    missing: { why: `It needs ${name}, and goodbots can't find it.`, fix: `To save it, ${save}` },
    unreadable: {
      why: `It needs ${name}, and goodbots can't read ${folder}/${name}.`,
      fix: "Let the user goodbots runs as read that file.",
    },
    malformed: {
      why: `${name} holds something no key has, such as a space or a line break.`,
      fix: `To save the key alone, ${save}`,
    },
    refused: { why: `It refused ${name}.`, fix: `Make a new one there. To save it, ${save}` },
  }[why];

  return { of, ...said };
};
