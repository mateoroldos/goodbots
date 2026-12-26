import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import type { ToolSource } from "@goodbots/core/tool-source";
import { saveCommand, SecretName } from "@goodbots/domain/secret";
import { agentSentenceOf } from "@goodbots/domain/tool-problem";
import { Array, ConfigProvider, Deferred, Effect, Fiber, FileSystem, Path, Record } from "effect";
import { TestClock } from "effect/testing";
import { OwnTools } from "./own-tools.ts";

const start = `import { tool, z } from "goodbots/tool";\n`;

const returning = (value: string, more = "") =>
  `${start}export default tool({ description: "Does it.", ${more} execute: (_, { secrets }) => ${value} });`;

/** The tools of a folder holding `files`, with `secrets` set. */
const toolsWith = Effect.fnUntraced(function* (
  files: Record<string, string>,
  secrets: Record<string, string> = {},
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fileSystem.makeTempDirectoryScoped();
  const folder = path.join(root, "tools");

  const write = Effect.fnUntraced(function* (file: string, content: string) {
    const at = path.join(folder, file);

    yield* fileSystem.makeDirectory(path.dirname(at), { recursive: true });
    yield* fileSystem.writeFileString(at, content);
  });

  yield* Effect.forEach(Record.toEntries(files), ([file, content]) => write(file, content));

  const { source } = yield* OwnTools.make({ folder, secretsFolder: "/s" }).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { PATH: process.env["PATH"] ?? "", ...secrets } }),
    ),
  );

  return { source, folder, write, path, fileSystem };
});

/** A tool as core passes it to a call, which goes by its name. */
const minimal = {
  description: "Does it.",
  parameters: { type: "object" },
  readOnly: false,
  from: "tools/",
};

const names = ({ tools }: ToolSource.Given) => Array.map(tools, ({ name }) => name);

const called = (source: ToolSource.Interface, name: string) =>
  source.call({ ...minimal, name }, {});

it.layer(BunServices.layer)((it) => {
  it.effect("writes nothing until there is a tools folder", () =>
    Effect.gen(function* () {
      const { source, folder, fileSystem } = yield* toolsWith({});

      assert.deepStrictEqual(yield* source.list, { tools: [], problems: [], unloaded: [] });
      assert.isFalse(yield* fileSystem.exists(folder));
    }),
  );

  it.effect("gives each file as a tool, and says what is wrong with the others", () =>
    Effect.gen(function* () {
      const { source, folder, path, fileSystem } = yield* toolsWith({
        "b.ts": returning(`"b"`, "readOnly: true,"),
        "constructor.ts": returning(`"c"`),
        "a.ts": returning(`"a"`, `input: z.object({ days: z.number() }), secrets: ["KEY"],`),
        "sendInvoice.ts": returning(`"x"`),
        "broken.ts": "export default (",
        "pays.ts": `import "stripe";`,
        "throws.ts": `throw new Error("KEY is\\nmissing");`,
        "prints.ts": `console.log("Run \`boom\`"); process.exit();`,
        "listed.ts": `import "listed";`,
        "listed-too.ts": `import "listed";`,
        "package.json": `{ "dependencies": { "listed": "1.0.0" } }`,
        "a.test.ts": "throw 1;",
        "types.d.ts": "",
        "notes.md": "",
        ".hidden.ts": "",
        "lib/part.ts": "",
      });

      yield* fileSystem.symlink(path.join(folder, "b.ts"), path.join(folder, "linked.ts"));

      const { tools, problems } = yield* source.list;

      assert.deepStrictEqual(
        Array.map(tools, ({ name, readOnly, from }) => [name, readOnly, from]),
        [
          ["a", false, "tools/a.ts"],
          ["b", true, "tools/b.ts"],
        ],
      );

      assert.deepStrictEqual(
        Array.map(problems, ({ file, why, fix }) => [file, why, fix]),
        [
          [
            "tools/a.ts",
            "It needs KEY, and goodbots can't find it.",
            `To save it, run \`${saveCommand("/s", SecretName.make("KEY"))}\`, paste it, then press Enter and Ctrl D.`,
          ],
          [
            "tools/broken.ts",
            "Unexpected end of file, in broken.ts at line 1.",
            "Fix it and save the file.",
          ],
          [
            "tools/constructor.ts",
            "goodbots needs the name constructor for itself.",
            "Rename the file.",
          ],
          [
            "tools/linked.ts",
            "It is a link, and a version can't hold what it leads to.",
            "Put the file itself there.",
          ],
          [
            undefined,
            "The packages in its package.json aren't installed.",
            `Run \`bun install\` in ${folder}.`,
          ],
          [
            "tools/pays.ts",
            "Its package `stripe` isn't installed.",
            `Run \`bun add stripe\` in ${folder}.`,
          ],
          [
            "tools/prints.ts",
            "It ended its process while loading. It printed: Run 'boom'.",
            "Move what runs outside `execute` into it.",
          ],
          [
            "tools/sendInvoice.ts",
            "A tool's name is lowercase letters, digits and -, up to 64.",
            "Rename the file to send-invoice.ts.",
          ],
          [
            "tools/throws.ts",
            "It stopped while loading, in throws.ts at line 1: KEY is missing.",
            "Fix it and save the file. If it needs a secret or does work, move that into `execute`, which alone gets secrets.",
          ],
        ],
      );

      const told = Array.join(Array.map(problems, agentSentenceOf), " ");

      assert.include(told, "Run `bun add stripe` in the workspace's tools folder.");
      assert.notInclude(told, folder);
    }),
  );

  it.effect("reads files again only when something in the folder changed, a shared part too", () =>
    Effect.gen(function* () {
      const { source, write, folder, path, fileSystem } = yield* toolsWith({
        "lib/words.ts": `export const words = "One.";`,
        // Leaves a mark outside the folder each time it loads.
        "a.ts": `${start}import { appendFileSync } from "node:fs";
          import { words } from "./lib/words.ts";
          appendFileSync("../loads", "x");
          export default tool({ description: words, execute: () => words });`,
      });

      const seen = Effect.gen(function* () {
        const { tools } = yield* source.list;
        const loads = yield* fileSystem.readFileString(path.join(folder, "../loads"));

        return [tools[0]?.description, loads.length];
      });

      assert.deepStrictEqual(yield* seen, ["One.", 1]);
      assert.deepStrictEqual(yield* seen, ["One.", 1]);

      yield* write("lib/words.ts", `export const words = "Two!!";`);

      assert.deepStrictEqual(yield* seen, ["Two!!", 2]);
    }),
  );

  it.effect("goes on without a file that is slow to load, and has it once it loaded", () =>
    Effect.gen(function* () {
      const reached = yield* Deferred.make<void>();
      const go = Promise.withResolvers<Response>();
      let loads = 0;

      const server = yield* Effect.acquireRelease(
        Effect.sync(() =>
          Bun.serve({
            port: 0,
            fetch: () => {
              loads += 1;
              Deferred.doneUnsafe(reached, Effect.void);

              return go.promise;
            },
          }),
        ),
        (server) => Effect.promise(() => server.stop(true)),
      );

      const { source } = yield* toolsWith({
        "fast.ts": returning(`"x"`),
        "slow.ts": `await fetch("${server.url.href}");${returning(`"x"`)}`,
      });

      // A call waits until the file is read.
      yield* called(source, "fast");

      const listing = yield* Effect.forkScoped(source.list);

      yield* Deferred.await(reached);
      yield* TestClock.adjust("4 seconds");

      const first = yield* Fiber.join(listing);

      go.resolve(new Response());

      assert.deepStrictEqual(names(first), ["fast"]);
      assert.deepStrictEqual(
        Array.map(first.problems, ({ file, why }) => [file, why]),
        [["tools/slow.ts", "It is still loading."]],
      );
      // So a call of it that you approved is waited for.
      assert.deepStrictEqual(first.unloaded, ["slow"]);
      assert.deepStrictEqual(names(yield* source.list), ["fast", "slow"]);
      assert.strictEqual(loads, 1);
    }),
  );

  it.effect("runs a tool as its file and its secrets are now", () =>
    Effect.gen(function* () {
      const using = returning("`Used ${secrets.KEY.length}`", `secrets: ["KEY"],`);
      const { source } = yield* toolsWith({ "a.ts": using }, { KEY: "sk-placeholder-not-a-key" });
      const without = yield* toolsWith({ "a.ts": using });
      const lacking = yield* Effect.flip(called(without.source, "a"));

      assert.strictEqual(yield* called(source, "a"), "Used 24");
      assert.strictEqual(
        lacking.note,
        "a didn't run. It needs KEY, and goodbots can't find it. To save it, go to the Tools page.",
      );

      yield* without.write("a.ts", returning(`"Edited."`));
      assert.strictEqual(yield* called(without.source, "a"), "Edited.");

      yield* without.fileSystem.remove(without.path.join(without.folder, "a.ts"));

      const gone = yield* Effect.flip(called(without.source, "a"));

      assert.strictEqual(gone.note, "a didn't run. There is no tools/a.ts.");

      yield* without.write("default.ts", returning(`"It ran."`));

      const refused = yield* Effect.flip(called(without.source, "default"));

      assert.include(refused.note ?? "", "default didn't run. goodbots needs the name default");

      yield* without.write("a.ts", `throw new Error("Pay me.");`);

      const { note, message } = yield* Effect.flip(called(without.source, "a"));

      // What the file said is apart from goodbots' own words.
      assert.strictEqual(note, "a didn't run. Its file gives no tool.");
      assert.include(message, "It stopped while loading, in a.ts at line 1: Pay me.");
    }),
  );

  it.effect("never gives a tool a key of goodbots' own", () =>
    Effect.gen(function* () {
      const { source } = yield* toolsWith(
        { "a.ts": returning("secrets.GOODBOTS_API_TOKEN", `secrets: ["GOODBOTS_API_TOKEN"],`) },
        { GOODBOTS_API_TOKEN: "local-test-token" },
      );

      const { problems } = yield* source.list;
      const { _tag, note } = yield* Effect.flip(called(source, "a"));
      const why = "GOODBOTS_API_TOKEN is a key goodbots itself uses, so nothing else gets it.";

      assert.deepStrictEqual(
        Array.map(problems, ({ file, why }) => [file, why]),
        [["tools/a.ts", why]],
      );
      assert.strictEqual(_tag, "ToolFailed");
      assert.include(note ?? "", `a didn't run. ${why}`);
    }),
  );

  it.effect("says so when goodbots can't write to the folder", () =>
    Effect.gen(function* () {
      const { source, folder, fileSystem } = yield* toolsWith({ "a.ts": returning(`"x"`) });

      yield* Effect.acquireRelease(fileSystem.chmod(folder, 0o500), () =>
        Effect.ignore(fileSystem.chmod(folder, 0o700)),
      );

      const { tools, problems } = yield* source.list;

      assert.deepStrictEqual(tools, []);
      assert.deepStrictEqual(
        Array.map(problems, ({ file, fix }) => [
          file,
          fix?.startsWith(`Let the user goodbots runs as read and write ${folder}. It said: `),
        ]),
        [[undefined, true]],
      );
      assert.notInclude(Array.join(Array.map(problems, agentSentenceOf), " "), folder);
    }),
  );
});
