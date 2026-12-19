import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Settings } from "@goodbots/core/settings";
import { Effect, FileSystem, Logger, String } from "effect";
import { WorkspaceSettings } from "./settings.ts";

/** A workspace folder whose `goodbots.yaml` holds `text`. */
const folderWith = Effect.fnUntraced(function* (text: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const folder = yield* fileSystem.makeTempDirectoryScoped();

  yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, text);

  return folder;
});

/** The settings of `folder` as they apply. */
const settingsOf = (folder: string) =>
  Settings.Service.use((settings) => settings.current).pipe(
    Effect.provide(WorkspaceSettings.layer({ folder })),
  );

const usual = ["anthropic/claude-opus-5-5"];

it.layer(BunServices.layer)("goodbots.yaml", (it) => {
  it.effect.each([
    { case: "only a comment", text: "# Settings\n", model: usual, warnings: [] },
    { case: "nothing", text: "", model: usual, warnings: [] },
    {
      case: "one model",
      text: "version: 1\nmodel: openrouter/moonshotai/kimi-k2\n",
      model: ["openrouter/moonshotai/kimi-k2"],
      warnings: [],
    },
    {
      case: "several models",
      text: "model:\n  - openai/gpt-x\n  - anthropic/claude-x\n",
      model: ["openai/gpt-x", "anthropic/claude-x"],
      warnings: [],
    },
    {
      case: "a model that isn't a name",
      text: "version: 1\n\nmodel: 5\n",
      model: usual,
      warnings: [["model", 3]],
    },
    {
      case: "a model without its provider",
      text: "model: gpt-x\n",
      model: usual,
      warnings: [["model", 1]],
    },
    {
      case: "a setting goodbots doesn't know, beside one it does",
      text: "modle: openai/gpt-x\nmodel: openai/gpt-y\n",
      model: ["openai/gpt-y"],
      warnings: [["modle", 1]],
    },
    {
      case: "a setting written twice as its first",
      text: "model: openai/gpt-x\nversion: 1\nmodel: openai/gpt-y\n",
      model: ["openai/gpt-x"],
      warnings: [["model", 3]],
    },
    {
      case: "a later format, with settings of its own",
      text: "version: 2\nmodel: openai/gpt-x\nvoice: loud\n",
      model: ["openai/gpt-x"],
      warnings: [["version", 1]],
    },
    {
      case: "a version that isn't a number",
      text: "version: one\n",
      model: usual,
      warnings: [["version", 1]],
    },
    {
      case: "text that isn't YAML",
      text: "model: openai/gpt-x\nrules: [\n",
      model: usual,
      warnings: [[undefined, 3]],
    },
    {
      case: "a value that points nowhere",
      text: "version: 1\nmodel: *nope\n",
      model: usual,
      warnings: [["model", 2]],
    },
    { case: "a list", text: "- model\n", model: usual, warnings: [[undefined, undefined]] },
    {
      case: "a file too large for History",
      text: `model: openai/gpt-x\n#${String.repeat(1024 * 1024)("a")}\n`,
      model: usual,
      warnings: [[undefined, undefined]],
    },
  ])("reads $case, and warns about what it can't use", ({ text, model, warnings }) =>
    Effect.gen(function* () {
      const settings = yield* settingsOf(yield* folderWith(text));

      assert.deepStrictEqual([...settings.model], model);
      assert.deepStrictEqual(
        settings.warnings.map(({ field, line }) => [field, line]),
        warnings,
      );
    }),
  );

  it.effect(
    "reads the file's next edit on the next read, and the defaults once the file is gone",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith("model: openai/gpt-x\n");

        const models = yield* Effect.gen(function* () {
          const settings = yield* Settings.Service;
          const first = yield* settings.current;

          yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, "model: openai/gpt-y\n");

          const second = yield* settings.current;

          yield* fileSystem.remove(`${folder}/goodbots.yaml`);

          const gone = yield* settings.current;

          return [
            [...first.model],
            [...second.model],
            [...gone.model],
            [`${gone.warnings.length}`],
          ];
        }).pipe(Effect.provide(WorkspaceSettings.layer({ folder })));

        assert.deepStrictEqual(models, [["openai/gpt-x"], ["openai/gpt-y"], usual, ["1"]]);
      }),
  );

  it.effect(
    "logs a warning at start and once more only when it changes, however often it is read",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith("model: 5\n");
        const logged: Array<unknown> = [];

        const logger = Logger.make(({ message }) => {
          logged.push(message);
        });

        yield* Effect.gen(function* () {
          const settings = yield* Settings.Service;
          const atStart = logged.flat().length;

          yield* settings.current;
          yield* settings.current;
          yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, "model: 6\nmodle: x\n");
          yield* settings.current;

          assert.strictEqual(atStart, 1);
        }).pipe(
          Effect.provide(WorkspaceSettings.layer({ folder })),
          Effect.provide(Logger.layer([logger])),
        );

        assert.deepStrictEqual(logged.flat(), [
          "goodbots.yaml line 1, model: it must be provider/model, or a list of them, so the default applies",
          "goodbots.yaml line 1, model: it must be provider/model, or a list of them, so the default applies\ngoodbots.yaml line 2, modle: goodbots doesn't know this setting",
        ]);
      }),
  );
});
