import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, assert, beforeAll, it, onTestFinished } from "@effect/vitest";

/** The most a test here takes: each starts real programs, which can need seconds on a busy machine. */
const toStart = 20_000;

const workspace = mkdtempSync(join(tmpdir(), "tool-command-"));

beforeAll(() => {
  mkdirSync(join(workspace, "tools"));
  writeFileSync(join(workspace, "tools/broken.ts"), `import "stripe";`);
  writeFileSync(
    join(workspace, "tools/greet.ts"),
    `import { tool, z } from "goodbots/tool";
    export default tool({
      description: "Greets.",
      input: z.object({ name: z.string() }),
      secrets: ["KEY"],
      execute: ({ name }, { secrets }) => (console.log("With", secrets.KEY), "Hi " + name),
    });`,
  );
});

afterAll(() => rmSync(workspace, { recursive: true }));

/** What `bun run tool` prints for `asked`: its answer, what it says beside it, and its exit code. */
const commandIn = (folder: string, ...asked: ReadonlyArray<string>) => {
  const script = join(import.meta.dirname, "../../../scripts/tool.ts");

  const { stdout, stderr, status } = spawnSync("bun", [script, ...asked], {
    encoding: "utf8",
    env: { ...process.env, GOODBOTS_WORKSPACE: folder, KEY: "sk-placeholder-not-a-key" },
  });

  return [stdout, stderr, status] as const;
};

const command = (...asked: ReadonlyArray<string>) => commandIn(workspace, ...asked);

const missing = `tools/broken.ts: Its package \`stripe\` isn't installed. Run \`bun add stripe\` in ${workspace}/tools.\n`;

it(
  "runs a tool as an agent would, and gives its answer apart from what it printed",
  () => {
    assert.deepStrictEqual(command("greet", '{"name":"Tomi"}'), ["Hi Tomi\n", "With [KEY]\n", 0]);
  },
  toStart,
);

it(
  "lists your tools and what is wrong with the others",
  () => {
    assert.deepStrictEqual(command(), ["greet: Greets.\n", `\nProblems:\n${missing}`, 1]);
  },
  toStart,
);

it(
  "says that there are no tools yet only while no file is there",
  () => {
    const empty = mkdtempSync(join(tmpdir(), "tool-command-"));

    onTestFinished(() => rmSync(empty, { recursive: true }));

    const [none, , ended] = commandIn(empty);

    mkdirSync(join(empty, "tools"), { recursive: true });
    writeFileSync(join(empty, "tools/broken.ts"), "export default (");

    const [listed, problems] = commandIn(empty);

    assert.deepStrictEqual([`${none}`.startsWith("No tools in"), ended], [true, 0]);
    assert.strictEqual(listed, "");
    assert.include(problems, "tools/broken.ts: Unexpected end of file, in broken.ts at line 1.");
  },
  toStart,
);

it(
  "fails for a tool that can't be loaded, and says why",
  () => {
    assert.deepStrictEqual(command("broken"), ["", missing, 1]);
  },
  toStart,
);
