import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { saveCommand } from "@goodbots/domain/secret";
import { Array, ConfigProvider, Effect, FileSystem, Path, Record } from "effect";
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

  const { list } = yield* OwnTools.make({ folder, secretsFolder: "/s" }).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv({ env: { PATH: process.env["PATH"] ?? "", ...secrets } }),
    ),
  );

  return { list, folder, write, path, fileSystem };
});

it.layer(BunServices.layer)((it) => {
  it.effect("writes nothing until there is a tools folder", () =>
    Effect.gen(function* () {
      const { list, folder, fileSystem } = yield* toolsWith({});

      assert.deepStrictEqual(yield* list, { tools: [], problems: [], unloaded: [] });
      assert.isFalse(yield* fileSystem.exists(folder));
    }),
  );

  it.effect("gives each file as a tool, and says what is wrong with the others", () =>
    Effect.gen(function* () {
      const { list, folder, path, fileSystem } = yield* toolsWith({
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

      const { tools, problems } = yield* list;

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
            `To save it, run \`${saveCommand("/s", "KEY")}\`, paste it, then press Enter and Ctrl D.`,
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
    }),
  );

  it.effect("reads files again only when something in the folder changed, a shared part too", () =>
    Effect.gen(function* () {
      const { list, write, folder, path, fileSystem } = yield* toolsWith({
        "lib/words.ts": `export const words = "One.";`,
        // Leaves a mark outside the folder each time it loads.
        "a.ts": `${start}import { appendFileSync } from "node:fs";
          import { words } from "./lib/words.ts";
          appendFileSync("../loads", "x");
          export default tool({ description: words, execute: () => words });`,
      });

      const seen = Effect.gen(function* () {
        const { tools } = yield* list;
        const loads = yield* fileSystem.readFileString(path.join(folder, "../loads"));

        return [tools[0]?.description, loads.length];
      });

      assert.deepStrictEqual(yield* seen, ["One.", 1]);
      assert.deepStrictEqual(yield* seen, ["One.", 1]);

      yield* write("lib/words.ts", `export const words = "Two!!";`);

      assert.deepStrictEqual(yield* seen, ["Two!!", 2]);
    }),
  );

  it.effect("says so when goodbots can't write to the folder", () =>
    Effect.gen(function* () {
      const { list, folder, fileSystem } = yield* toolsWith({ "a.ts": returning(`"x"`) });

      yield* Effect.acquireRelease(fileSystem.chmod(folder, 0o500), () =>
        Effect.ignore(fileSystem.chmod(folder, 0o700)),
      );

      const { tools, problems } = yield* list;

      assert.deepStrictEqual(tools, []);
      assert.deepStrictEqual(
        Array.map(problems, ({ file, fix }) => [file, fix]),
        [[undefined, `Let the user goodbots runs as read and write ${folder}.`]],
      );
    }),
  );
});
