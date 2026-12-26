import { existsSync } from "node:fs";
import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { ToolSource } from "@goodbots/core/tool-source";
import { SecretName } from "@goodbots/domain/secret";
import {
  ConfigProvider,
  Deferred,
  Effect,
  Fiber,
  FileSystem,
  Path,
  Record,
  Redacted,
  Result,
} from "effect";
import { TestClock } from "effect/testing";
import { ToolProcess } from "./tool-process.ts";
import { ToolsFolder } from "./tools-folder.ts";

const { MissingPackage, Refused, Stopped, TookTooLong } = ToolProcess.Unreadable.cases;

const correct = "Correct the import. One of a file of yours starts with `./` or `../`.";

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

const useAnObject = "Use `z.object({ … })`, with `z` from goodbots/tool.";

const outsideExecute =
  "Fix it and save the file. If it needs a secret or does work, move that into `execute`, which alone gets secrets.";

/** What each file gives: what it says it is, or why it gives no tool. */
const described = Effect.fnUntraced(function* (files: Record<string, string>) {
  const tools = yield* toolsWith(files);

  return yield* Effect.all(
    Record.map(files, (_, file) =>
      Effect.match(tools.describe(file), {
        onSuccess: ({ _tag, ...description }) => description,
        onFailure: (why) => why,
      }),
    ),
    { concurrency: 4 },
  );
});

const running = (body: string) =>
  `${start}export default tool({ description: "x", execute: async () => { ${body} } });`;

/** A tool given the secret `KEY`. */
const using = (body: string) =>
  `${start}export default tool({
    description: "x", secrets: ["KEY"], execute: (_, { secrets }) => { ${body} },
  });`;

const returning = (value: string) => running(`return ${value};`);

/** Starts a program that ignores SIGTERM and holds the tool's output, sends its pid to `address`, and waits for it. */
const stuck = (address: string) =>
  running(`
    console.log("Waiting");
    const child = Bun.spawn(["sh", "-c", "trap '' TERM; echo ready >&2; while :; do sleep 1; done"], {
      stdio: ["ignore", "inherit", "pipe"],
    });
    await child.stderr.getReader().read();
    await fetch("${address}", { method: "POST", body: String(child.pid) });
    await child.exited;`);

const isAlive = (pid: string) => existsSync(`/proc/${pid}/cwd`);

/** What the tool said of its failure. */
const failed = (message: string) => new ToolSource.ToolFailed({ message });

/** goodbots' own words, and apart from them what the tool or its file said. */
const didNotRun = (note: string, message = "") => new ToolSource.ToolFailed({ note, message });

const unknown = (note: string, message = "") => new ToolSource.OutcomeUnknown({ note, message });

/** What a call of each file with `input` answers, or how it ended without an answer. */
const called = Effect.fnUntraced(function* (
  files: Record<string, string>,
  input: Record<string, unknown> = {},
) {
  const tools = yield* toolsWith(files);

  return yield* Effect.all(
    Record.map(files, (_, file) =>
      Effect.map(tools.call(file, input, {}), ({ answer }) => Result.merge(answer)),
    ),
    { concurrency: 5 },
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
          secrets: [SecretName.make("KEY")],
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

  it.effect("says why a file gives no tool, and how to fix it", () =>
    Effect.gen(function* () {
      const withInput = (input: string) =>
        `${start}export default tool({ description: "x", input: ${input}, execute: () => {} });`;

      const found = yield* described({
        "syntax.ts": "const a = 1;\nexport default {;\n",
        "throws.ts": `const run = () => {\n  throw new Error("Run \`boom\`");\n};\nrun();`,
        "exits.ts": `console.log("Bye."); process.exit(0);`,
        "package.ts": `import "@acme/api/v2";`,
        "command.ts": `import "stripe; boom";`,
        "almost.ts": `import "goodbot/tool";`,
        "almost-inside.ts": `import "goodbots/tools";`,
        "unmarked.ts": `import "lib/gone.ts";`,
        "export.ts": `import { gone } from "node:path"; gone;`,
        "module.ts": `import "./lib/gone.ts";`,
        "unreadable.ts": `import { writeFileSync } from "node:fs";
          writeFileSync("lib/locked.ts", "", { mode: 0 });
          await import("./lib/locked.ts");`,
        "empty.ts": "",
        "second.ts": `${minimal}export const refund = tool({ description: "x", execute: () => {} });`,
        "no-description.ts": `${start}export default tool({ execute: () => {} });`,
        "no-execute.ts": `${start}export default tool({ description: "x" });`,
        "field.ts": `${start}export default tool({ desciption: "x", execute: () => {} });`,
        "secret-value.ts": `${start}export default tool({ description: "x", secrets: ["sk-placeholder-not-a-key"], execute: () => {} });`,
        "text.ts": withInput("z.string()"),
        "date.ts": withInput("z.object({ on: z.date() })"),
        "not.ts": withInput(`{ type: "object", not: { required: ["a"] } }`),
        "undescribed.ts": withInput(`{ "~standard": { validate: () => {} } }`),
      });

      const noSchema = Refused.make({
        why: "Its `input` isn't a schema of an object that can say itself as JSON Schema.",
        fix: useAnObject,
      });

      assert.deepStrictEqual(found, {
        "syntax.ts": Refused.make({
          why: 'Expected identifier but found ";", in syntax.ts at line 2.',
          fix: "Fix it and save the file.",
        }),
        "throws.ts": Refused.make({
          why: "It stopped while loading, in throws.ts at line 2: Run 'boom'",
          fix: outsideExecute,
        }),
        "exits.ts": Stopped.make({ printed: "Bye.\n" }),
        "package.ts": MissingPackage.make({ name: "@acme/api", isListed: false }),
        "command.ts": Refused.make({
          why: "Nothing is at `stripe; boom`, which command.ts imports.",
          fix: "Correct the import. One of a file of yours starts with `./` or `../`.",
        }),
        "almost.ts": Refused.make({
          why: "Nothing is at `goodbot/tool`, which almost.ts imports.",
          fix: "Import `tool` and `z` from `goodbots/tool`.",
        }),
        "almost-inside.ts": Refused.make({
          why: "Nothing is at `goodbots/tools`, which almost-inside.ts imports.",
          fix: "Import `tool` and `z` from `goodbots/tool`.",
        }),
        "unmarked.ts": Refused.make({
          why: "Nothing is at `lib/gone.ts`, which unmarked.ts imports.",
          fix: correct,
        }),
        "export.ts": Refused.make({
          why: "Export named 'gone' not found in module 'node:path'.",
          fix: "Correct the import, or export that name.",
        }),
        "module.ts": Refused.make({
          why: "Nothing is at `./lib/gone.ts`, which module.ts imports.",
          fix: correct,
        }),
        "unreadable.ts": Refused.make({
          why: 'EACCES reading "lib/locked.ts".',
          fix: "Let the user goodbots runs as read that file.",
        }),
        "empty.ts": Refused.make({
          why: "It has no `export default tool({ … })`.",
          fix: "Add one, or move the file to tools/lib/ if it is a part other tools share.",
        }),
        "second.ts": Refused.make({
          why: "It exports a second tool, `refund`.",
          fix: "Give each tool a file of its own.",
        }),
        "no-description.ts": Refused.make({
          why: "It has no `description`.",
          fix: "Say what the tool does and when to use it: an agent chooses it by that.",
        }),
        "no-execute.ts": Refused.make({
          why: "It has no `execute`.",
          fix: "Add the function that runs a call.",
        }),
        "field.ts": Refused.make({
          why: "A tool has no `desciption`.",
          fix: "Remove it or correct its name: a tool has description, input, readOnly, secrets, execute.",
        }),
        "secret-value.ts": Refused.make({
          why: "Its `secrets` aren't a list of names.",
          fix: 'List names, never values, as in `secrets: ["STRIPE_KEY"]`.',
        }),
        "text.ts": Refused.make({ why: "Its `input` isn't an object.", fix: useAnObject }),
        "date.ts": Refused.make({
          why: "Its `input` can't be told to an agent: Date cannot be represented in JSON Schema.",
          fix: "Use only what JSON holds. A date is text: `z.iso.date()`, or `z.iso.datetime()` with its time.",
        }),
        "not.ts": Refused.make({
          why: "Its `input` can't be told to an agent: not is not supported in Zod (except { not: {} } for never).",
          fix: useAnObject,
        }),
        "undescribed.ts": noSchema,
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

  it.effect(
    "runs a tool with the input its schema gives, and never with a field it does not have",
    () =>
      Effect.gen(function* () {
        const answers = yield* called(
          {
            "default.ts": `${start}export default tool({
            description: "x",
            input: z.looseObject({ client: z.string(), days: z.number().default(30) }),
            execute: ({ client, days }) => \`\${client} \${days}\`,
          });`,
            "plain.ts": `${start}export default tool({
            description: "x",
            input: {
              type: "object",
              properties: { days: { type: "integer", default: 30 } },
              additionalProperties: true,
            },
            execute: ({ days }) => days,
          });`,
            "wrong.ts": `${start}export default tool({
            description: "x",
            input: z.object({ bill: z.object({ days: z.number() }), client: z.string() }),
            execute: () => { throw new Error("It ran"); },
          });`,
            "misspelt.ts": `${start}export default tool({
            description: "x",
            input: z.object({ client: z.string(), bills: z.unknown().optional() }),
            execute: () => { throw new Error("It ran"); },
          });`,
            "takes-nothing.ts": running(`throw new Error("It ran");`),
          },
          { client: "Tomi", bill: { days: "3" } },
        );

        assert.deepStrictEqual(answers, {
          "default.ts": "Tomi 30",
          "plain.ts": "30",
          "wrong.ts": didNotRun(
            "wrong didn't run. Its input isn't what it takes.",
            "bill.days: Invalid input: expected number, received string",
          ),
          "misspelt.ts": didNotRun(
            "misspelt didn't run. Its input isn't what it takes.",
            "It has no field bill. Its fields: client, bills.",
          ),
          "takes-nothing.ts": didNotRun(
            "takes-nothing didn't run. Its input isn't what it takes.",
            "It has no field client, bill. It takes nothing.",
          ),
        });
      }),
  );

  it.effect(
    "gives an answer as text, and tells a call that failed from one that may have done what it was asked",
    () =>
      Effect.gen(function* () {
        const answers = yield* called({
          "text.ts": returning(`"As it is."`),
          "nothing.ts": returning("undefined"),
          "json.ts": returning(`{ on: new Date(0), list: [1, null], left: undefined }`),
          "throws.ts": running(`throw new Error("No such client.");`),
          "throws-nothing.ts": running("throw new Error();"),
          "throws-odd.ts": running("throw Object.create(null);"),
          "gone.ts": `import "stripe";`,
          "exits-early.ts": "process.exit(0);",
          "exits.ts": running("process.exit(0);"),
          "response.ts": returning("[new Response()]"),
          "bytes.ts": returning(`{ file: Buffer.from("x") }`),
          "generator.ts": returning("(function* () {})()"),
          "function.ts": returning("() => {}"),
          "cyclic.ts": running("const a = []; a.push(a); return a;"),
          "big.ts": returning(`"x".repeat(50_000_000)`),
        });

        assert.deepStrictEqual(
          { ...answers, "big.ts": String(answers["big.ts"]).slice(999_998) },
          {
            "text.ts": "As it is.",
            "nothing.ts": "Done.",
            "json.ts": '{"on":"1970-01-01T00:00:00.000Z","list":[1,null]}',
            "throws.ts": failed("No such client."),
            "throws-nothing.ts": failed("Error"),
            "throws-odd.ts": failed("[Object: null prototype] {}"),
            "gone.ts": didNotRun("gone didn't run. Its package `stripe` isn't installed."),
            "exits-early.ts": didNotRun(
              "exits-early didn't run. Its file stopped before it answered.",
            ),
            "exits.ts": unknown("exits stopped before it answered."),
            "response.ts": unknown(
              "response ended, but goodbots can't pass on what it returned.",
              "It returned a Response, which isn't text or JSON.",
            ),
            "bytes.ts": unknown(
              "bytes ended, but goodbots can't pass on what it returned.",
              "It returned a Uint8Array, which isn't text or JSON.",
            ),
            "generator.ts": unknown(
              "generator ended, but goodbots can't pass on what it returned.",
              "It returned a Generator, which isn't text or JSON.",
            ),
            "function.ts": unknown(
              "function ended, but goodbots can't pass on what it returned.",
              "It returned a function, which isn't text or JSON.",
            ),
            "cyclic.ts": unknown(
              "cyclic ended, but goodbots can't pass on what it returned.",
              "It returned what JSON can't hold.",
            ),
            "big.ts": "xx\n\n[Cut here: it was 50000000 characters long.]",
          },
        );
      }),
  );

  it.effect("keeps the start of what a tool prints, and lets it print the rest", () =>
    Effect.gen(function* () {
      const tools = yield* toolsWith({
        "prints.ts": running(`
          console.log("{}");
          process.stdout.write(new Uint8Array([0xff, 0x00, 0x0a]));
          for (let i = 0; i < 2000; i++) console.error("x".repeat(1000));
          return "Printed.";`),
      });

      const { answer, printed } = yield* tools.call("prints.ts", {}, {});

      assert.deepStrictEqual(answer, Result.succeed("Printed."));
      assert.strictEqual(printed.slice(0, 7), "{}\n\ufffd\0\nx");
      assert.strictEqual(printed.length, 64_000);
    }),
  );

  it.effect(
    "gives a call its secrets, only through its context, and hides them in all it says",
    () =>
      Effect.gen(function* () {
        const tools = yield* toolsWith({
          "answers.ts": using(`
          console.log("Using", secrets.KEY);
          return { keys: Object.keys(secrets), key: secrets.KEY, env: process.env.KEY };`),
          "throws.ts": using("throw new Error(`No access with ${secrets.KEY}`);"),
          "unanswerable.ts": using(
            "return { [Symbol.toStringTag]: secrets.KEY, *[Symbol.iterator]() {} };",
          ),
          "cut.ts": using(`return "x".repeat(999_990) + secrets.KEY;`),
          "throws-cut.ts": using(`throw new Error("x".repeat(999_990) + secrets.KEY);`),
        });

        const secrets = { KEY: Redacted.make("sk-placeholder-not-a-key") };
        const answers = yield* tools.call("answers.ts", {}, secrets);
        const throws = yield* tools.call("throws.ts", {}, secrets);
        const unanswerable = yield* tools.call("unanswerable.ts", {}, secrets);
        const cut = yield* tools.call("cut.ts", {}, secrets);
        const throwsCut = yield* tools.call("throws-cut.ts", {}, secrets);

        assert.deepStrictEqual(answers, {
          answer: Result.succeed('{"keys":["KEY"],"key":"[KEY]"}'),
          printed: "Using [KEY]\n",
        });
        assert.deepStrictEqual(Result.merge(throws.answer), failed("No access with [KEY]"));
        assert.notInclude(throws.printed, "sk-");
        assert.deepStrictEqual(
          Result.merge(unanswerable.answer),
          unknown(
            "unanswerable ended, but goodbots can't pass on what it returned.",
            "It returned a [KEY], which isn't text or JSON.",
          ),
        );
        assert.notInclude(String(Result.merge(cut.answer)), "sk-");
        assert.notInclude(String(Result.merge(throwsCut.answer)), "sk-");
      }),
  );

  it.effect("stops a call at two minutes, with all it started, even what ignores being asked", () =>
    Effect.gen(function* () {
      const [reached, address] = yield* reachable;
      const tools = yield* toolsWith({ "stuck.ts": stuck(address) });
      const calling = yield* Effect.forkScoped(tools.call("stuck.ts", {}, {}));
      const pid = yield* Deferred.await(reached);

      yield* TestClock.adjust("2 minutes");

      const { answer, printed } = yield* Fiber.join(calling);

      assert.deepStrictEqual(
        Result.merge(answer),
        unknown("stuck took over 2 minutes, the limit, so goodbots stopped it."),
      );
      assert.strictEqual(printed, "Waiting\n");
      assert.isFalse(isAlive(pid));
    }),
  );

  it.effect("ends the process and all it started when the call is stopped", () =>
    Effect.gen(function* () {
      const [reached, address] = yield* reachable;
      const tools = yield* toolsWith({ "stuck.ts": stuck(address) });
      const calling = yield* Effect.forkScoped(tools.call("stuck.ts", {}, {}));
      const pid = yield* Deferred.await(reached);

      yield* Fiber.interrupt(calling);

      assert.isFalse(isAlive(pid));
    }),
  );

  it.effect("ends the process and all it started when goodbots is killed", () =>
    Effect.gen(function* () {
      const [reached, address] = yield* reachable;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* fileSystem.makeTempDirectoryScoped();

      yield* ToolsFolder.prepare(folder);
      yield* fileSystem.writeFileString(path.join(folder, "stuck.ts"), stuck(address));

      const request = `{"_tag":"Call","file":"${path.join(folder, "stuck.ts")}","input":{},"secrets":{}}`;

      // Stands in for goodbots: it starts the runner as goodbots does, in a group of its own, until it is killed.
      const parent = Bun.spawn(
        [
          process.execPath,
          "-e",
          `require("node:child_process").spawn(process.execPath, ["node_modules/goodbots/runner.ts"], {
            detached: true, stdio: ["pipe", "ignore", "ignore", "pipe"],
          }).stdin.end(${JSON.stringify(request)});
          setInterval(() => {}, 1000);`,
        ],
        { cwd: folder },
      );

      const pid = yield* Deferred.await(reached);

      parent.kill("SIGKILL");

      yield* Effect.promise(async () => {
        while (isAlive(pid)) {
          await Bun.sleep(50);
        }
      });
    }),
  );

  it.effect("tells a tool that its call is stopped, so it can end cleanly", () =>
    Effect.gen(function* () {
      const [reached, address] = yield* reachable;
      const [told, farewell] = yield* reachable;

      const tools = yield* toolsWith({
        "polite.ts": `${start}export default tool({ description: "x", execute: async (_, { signal }) => {
          const stopped = new Promise((resolve) => signal.addEventListener("abort", resolve));
          await fetch("${address}");
          await stopped;
          await fetch("${farewell}", { method: "POST", body: "Bye" });
        } });`,
      });

      const calling = yield* Effect.forkScoped(tools.call("polite.ts", {}, {}));

      yield* Deferred.await(reached);
      yield* Fiber.interrupt(calling);

      assert.strictEqual(yield* Deferred.await(told), "Bye");
    }),
  );

  it.effect("gives a file none of goodbots' variables, nor what a .env or bunfig.toml sets", () =>
    Effect.gen(function* () {
      const tools = yield* toolsWith({
        ".env": "FROM_FILE=1",
        "bunfig.toml": `preload = ["./gone.ts"]`,
        "env.ts": "throw new Error(Object.keys(process.env).sort().join());",
      });

      assert.deepStrictEqual(
        yield* Effect.flip(tools.describe("env.ts")),
        Refused.make({
          why: "It stopped while loading, in env.ts at line 1: HOME,PATH",
          fix: outsideExecute,
        }),
      );
    }).pipe(
      Effect.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({
            PATH: "/usr/bin",
            HOME: "/nowhere",
            GOODBOTS_API_TOKEN: "local-test-token",
          }),
        ),
      ),
    ),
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
