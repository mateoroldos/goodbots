import { Schema } from "effect";
import type { SourceProblem } from "./tool-problem.ts";

/** What a shell reads as `text`: sh, bash, zsh and fish, which differ in what a backslash is between single quotes. */
const quoted = (text: string) =>
  `'${text.replaceAll(/['\\]/g, (character) => (character === "'" ? `'"'"'` : String.raw`'"\\"'`))}'`;

/**
 * The command that saves the secret `name` as a file in `folder`, an absolute path, that only you can read. It waits
 * for the value: paste it, then press Enter and Ctrl D.
 */
export const saveCommand = (folder: string, name: string) =>
  `sh -c 'umask 077; mkdir -p "$1"; cat > "$1/$2"' sh ${quoted(folder)} ${name}`;

const ownKeys = new Set([
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "EXA_API_KEY",
  "BRAVE_API_KEY",
]);

/** Whether `name` is a secret goodbots itself uses. No connection and no tool gets one: it would leave with the call. */
export const isOwnKey = (name: string) => name.startsWith("GOODBOTS_") || ownKeys.has(name);

/** Why goodbots can't use the secret `name`. */
export const SecretFault = Schema.Struct({
  name: Schema.String,
  why: Schema.Literals(["missing", "reserved", "unreadable", "malformed", "refused"]),
});

export type SecretFault = typeof SecretFault.Type;

/** What is wrong with a secret something needs, and what to do about it. Secrets are saved in `folder`, an absolute path. */
export const secretProblem = ({ name, why }: SecretFault, folder: string): SourceProblem => {
  const command = saveCommand(folder, name);
  const save = `run \`${command}\`, paste it, then press Enter and Ctrl D.`;
  const paste = { first: "Run this, then paste the key:", command };

  return {
    missing: {
      why: `It needs ${name}, and goodbots can't find it.`,
      fix: `To save it, ${save}`,
      save: paste,
    },
    reserved: {
      why: `${name} is a key goodbots itself uses, so nothing else gets it.`,
      fix: "Save the one it needs under a name of its own, such as LINEAR_TOKEN, and write that name in its place.",
    },
    unreadable: {
      why: `It needs ${name}, and goodbots can't read ${folder}/${name}.`,
      fix: "Let the user goodbots runs as read that file.",
    },
    malformed: {
      why: `${name} holds something no key has, such as a space or a line break.`,
      fix: `To save the key alone, ${save}`,
      save: paste,
    },
    refused: {
      why: `It refused ${name}.`,
      fix: `Make a new one there. To save it, ${save}`,
      save: { first: "Make a new one there, run this, then paste it:", command },
    },
  }[why];
};
