import type { Face } from "@goodbots/domain/face";

/** What a visitor chose for their agent, as they typed it. */
export interface Yours {
  name: string;
  instructions: string;
  face: Face;
}

/** The name as an agent takes it, or a stand-in for none. */
export const nameOf = (typed: string) => typed.trim().replaceAll(/ +/g, " ") || "Moxie";

/** The file goodbots would give an agent of this name. */
export const fileOf = (name: string) => {
  const words = name
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);

  return `${(words ?? ["agent"]).join("-")}.md`;
};

const parts = ["kind", "head", "eyes", "face", "clothes", "skin", "tee", "background"] as const;

/** A name YAML would read as a number or a yes or no needs quotes. It holds none: only letters, digits and spaces. */
const yaml = (name: string) =>
  /^(\d.*|true|false|null|yes|no|on|off)$/i.test(name) ? `"${name}"` : name;

/** What the agent is told, from what was typed. */
export const instructionsOf = (name: string, typed: string) =>
  `You are ${name}, my personal agent. ${typed.trim()}`.trim();

const agentFile = (name: string, face: Face, instructions: string) =>
  [
    "---",
    `name: ${yaml(name)}`,
    "face:",
    ...parts.flatMap((part) => (face[part] ? [`  ${part}: ${face[part]}`] : [])),
    "---",
    "",
    instructionsOf(name, instructions),
  ].join("\n");

/** What a coding agent is asked, to set goodbots up with this agent in it. */
export const promptOf = ({ name: typed, face, instructions }: Yours) => {
  const name = nameOf(typed);

  return `Set up goodbots on my machine, with an agent called ${name}.
https://github.com/mateoroldos/goodbots

1. Read "Run it" in the README. Tell me what you'll install and where, then wait for my OK.
2. Set it up with Docker, as it says there, and overwrite nothing. If I have no Docker, or port 4321 is taken, ask me what to do.
3. Save exactly this in the container, as /data/workspace/agents/${fileOf(name)}. "With Docker" in docs/guide.md says how to put a file in:

${agentFile(name, face, instructions)}

4. Run "docker compose exec goodbots bun run open" and give me the link it prints. I'll connect a model myself: never ask me for a key.
5. Ask me what I'd like to change in goodbots, and help me do it. Its code needs a clone, in another folder, with data of its own.`;
};
