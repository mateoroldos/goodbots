import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, FileSystem, Path, Record } from "effect";
import { TestClock } from "effect/testing";
import { ToolProcess } from "./tool-process.ts";
import { ToolsFolder } from "./tools-folder.ts";

const { TookTooLong } = ToolProcess.Unreadable.cases;

/** What `minimal` says it is. */
const nothingElse = {
  description: "Does it.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  readOnly: false,
  secrets: [],
};

/** A tools folder holding `files`, with goodbots' keys around it. */
const toolsWith = Effect.fnUntraced(function* (files: Record<string, string>) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* fileSystem.makeTempDirectoryScoped();

  yield* ToolsFolder.prepare(folder);
  yield* fileSystem.makeDirectory(path.join(folder, "lib"));
  yield* Effect.forEach(Record.toEntries(files), ([file, content]) =>
    fileSystem.writeFileString(path.join(folder, file), content),
  );

  return yield* ToolProcess.make(folder);
});

/** An address, and when a tool first reaches it: how a test knows that the tool runs. */
const reachable = Effect.gen(function* () {
  const reached = yield* Deferred.make<string>();

  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        port: 0,
        fetch: async (request) => {
          Deferred.doneUnsafe(reached, Effect.succeed(await request.text()));

          return new Response();
        },
      }),
    ),
    (server) => Effect.promise(() => server.stop(true)),
  );

  return [reached, server.url.href] as const;
});

const start = `import { tool, z } from "goodbots/tool";\n`;

const minimal = `${start}export default tool({ description: "Does it.", execute: () => {} });\n`;

/** What each file gives: what it says it is. */
const described = Effect.fnUntraced(function* (files: Record<string, string>) {
  const tools = yield* toolsWith(files);

  return yield* Effect.all(
    Record.map(files, (_, file) =>
      Effect.map(tools.describe(file), ({ _tag, ...description }) => description),
    ),
    { concurrency: 4 },
  );
});

it.layer(BunServices.layer)((it) => {
  it.effect("reads what a tool says it is, from any schema that says itself as JSON Schema", () =>
    Effect.gen(function* () {
      const object = {
        type: "object",
        properties: { city: { type: "string" } },
        required: ["city"],
      };

      const found = yield* described({
        "zod.ts": `${start}
          // Its own types and helpers may be exported too.
          export const cities = ["Rosario"];
          console.log("Loading");
          export default tool({
            description: " Books it. ",
            input: z.object({ city: z.string().describe("Where"), days: z.number().default(3) }),
            readOnly: true,
            secrets: ["KEY"],
            execute: () => {},
          });
          setInterval(() => {}, 1000);`,
        "plain.ts": `${start}export default tool({
          description: "Plain.", input: ${JSON.stringify(object)}, execute: () => {},
        });`,
        "none.ts": `${start}await Promise.resolve();\n${minimal.slice(start.length)}`,
      });

      assert.deepStrictEqual(found, {
        "zod.ts": {
          description: "Books it.",
          parameters: {
            $schema: "https://json-schema.org/draft/2020-12/schema",
            type: "object",
            properties: {
              city: { type: "string", description: "Where" },
              days: { type: "number", default: 3 },
            },
            required: ["city"],
            additionalProperties: false,
          },
          readOnly: true,
          secrets: ["KEY"],
        },
        "plain.ts": {
          description: "Plain.",
          parameters: { ...object, additionalProperties: false },
          readOnly: false,
          secrets: [],
        },
        "none.ts": nothingElse,
      });
    }),
  );

  it.effect("ends a file that never finishes loading", () =>
    Effect.gen(function* () {
      const [reached, address] = yield* reachable;
      const tools = yield* toolsWith({ "loop.ts": `await fetch("${address}"); while (true) {}` });
      const describing = yield* Effect.forkScoped(Effect.flip(tools.describe("loop.ts")));

      yield* Deferred.await(reached);
      yield* TestClock.adjust("10 seconds");

      assert.deepStrictEqual(yield* Fiber.join(describing), TookTooLong.make({}));
    }),
  );
});

// On the real clock: the process is given a moment to end.
it.live("takes what a file says at once, and ends what it leaves running", () =>
  Effect.gen(function* () {
    const tools = yield* toolsWith({
      "stays.ts": `${minimal}process.on("exit", () => { while (true) {} });`,
    });

    const { _tag, ...description } = yield* tools.describe("stays.ts");

    assert.deepStrictEqual(description, nothingElse);
  }).pipe(Effect.provide(BunServices.layer)),
);
