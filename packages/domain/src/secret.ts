import { Schema } from "effect";
import type { SourceProblem } from "./tool-problem.ts";

/** The name a secret is saved under, which is its file's and its variable's, and stands in a command as it is: `STRIPE_KEY`. */
export const SecretName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z_]\w*$/)),
  Schema.brand("SecretName"),
);

export type SecretName = typeof SecretName.Type;

/** What a shell reads as `text`: sh, bash, zsh and fish, which differ in what a backslash is between single quotes. */
const quoted = (text: string) =>
  `'${text.replaceAll(/['\\]/g, (character) => (character === "'" ? `'"'"'` : String.raw`'"\\"'`))}'`;

/**
 * The command that saves the secret `name` as a file in `folder`, an absolute path, that only you can read. It waits
 * for the value: paste it, then press Enter and Ctrl D. It takes away what was there first, as a file keeps who can read
 * it, and a link can lead to one others read.
 */
export const saveCommand = (folder: string, name: SecretName) =>
  `sh -c 'umask 077; mkdir -p "$1"; rm -f "$1/$2"; cat > "$1/$2"' sh ${quoted(folder)} ${name}`;

const reservedKeys = new Set([
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "EXA_API_KEY",
  "BRAVE_API_KEY",
  "TELEGRAM_BOT_TOKEN",
]);

/** Whether `name` is a secret goodbots itself uses. No connection and no tool gets one: it would leave with the call. */
export const isReservedKey = (name: string) =>
  name.startsWith("GOODBOTS_") || reservedKeys.has(name);

/** Why goodbots can't use the secret `name`. */
export const SecretFault = Schema.Struct({
  name: SecretName,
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
      agentFix: "To save it, go to the Tools page.",
      save: paste,
    },
    reserved: {
      why: `${name} is a key goodbots itself uses, so nothing else gets it.`,
      fix: "Save the one it needs under a name of its own, such as LINEAR_TOKEN, and write that name in its place.",
    },
    unreadable: {
      why: `It needs ${name}, and goodbots can't read the file it is saved in.`,
      fix: `Let the user goodbots runs as read ${folder}/${name}.`,
      agentFix: "Let the user goodbots runs as read that file.",
    },
    malformed: {
      why: `${name} holds something no key has, such as a space or a line break.`,
      fix: `To save the key alone, ${save}`,
      agentFix: "To save the key alone, go to the Tools page.",
      save: paste,
    },
    refused: {
      why: `It refused ${name}.`,
      fix: `Make a new one there. To save it, ${save}`,
      agentFix: "Make a new one there. To save it, go to the Tools page.",
      save: { first: "Make a new one there, run this, then paste it:", command },
    },
  }[why];
};
