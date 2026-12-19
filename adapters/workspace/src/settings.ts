import { Settings } from "@goodbots/core/settings";
import type { Warning } from "@goodbots/domain/settings";
import { defaultModel, Model } from "@goodbots/domain/settings";
import {
  Array,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Ref,
  Result,
  Schema,
  String,
} from "effect";
import { isMap, isNode, isScalar, LineCounter, parseDocument } from "yaml";
import { WorkspaceAgents } from "./agents.ts";

export interface Options {
  /** The workspace folder; its settings are in `goodbots.yaml`. */
  readonly folder: string;
}

/** The settings file, as History names it. */
export const file = "goodbots.yaml";

/** The format this goodbots writes. A file with a later one is read as far as this goodbots knows it. */
const version = 1;

const decodeModel = Schema.decodeUnknownOption(Model);

const decodeVersion = Schema.decodeUnknownOption(
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
);

/** A value as YAML gives it, whatever it is. */
const decodeValue = Schema.decodeUnknownSync(Schema.Unknown);

/** No model set. */
const unset = Option.none<Array.NonEmptyReadonlyArray<string>>();

/** The file as a whole is at fault, so every setting takes its default. */
const unusable = (message: string, line?: number) => ({
  model: unset,
  warnings: [{ field: undefined, line, message }] satisfies ReadonlyArray<Warning>,
});

/**
 * What `text` sets, field by field, and what is wrong with it. A field goodbots can't use is left out, so it takes
 * its default; text that isn't YAML sets nothing. Of a setting written twice, the first applies.
 */
const parse = (text: string) => {
  const lines = new LineCounter();
  const document = parseDocument(text, { lineCounter: lines, uniqueKeys: false });
  const [broken] = document.errors;

  if (broken !== undefined) {
    return unusable(
      `it isn't YAML, so every setting takes its default: ${broken.message}`,
      broken.linePos?.[0].line,
    );
  }

  if (document.contents === null) {
    return { model: unset, warnings: [] };
  }

  if (!isMap(document.contents)) {
    return unusable("it must hold settings as `name: value` lines");
  }

  const fields = Array.filterMap(document.contents.items, ({ key, value }) =>
    isScalar(key)
      ? Result.succeed({
          name: `${key.value}`,
          // Reading a value throws for an alias to nothing, or for more aliases than a file of settings has.
          value: Option.liftThrowable(() =>
            decodeValue(isNode(value) ? value.toJS(document) : value),
          )(),
          line: key.range ? lines.linePos(key.range[0]).line : undefined,
        })
      : Result.failVoid,
  );

  const firstOf = (name: string) => Array.findFirst(fields, (field) => field.name === name);

  const isLater = Option.exists(
    Option.flatMap(firstOf("version"), ({ value }) => Option.flatMap(value, decodeVersion)),
    (written) => written > version,
  );

  const problemWith = (field: (typeof fields)[number]) => {
    const { name, value } = field;

    if (Option.exists(firstOf(name), (first) => first !== field)) {
      return Option.some("it is set twice: the first one applies");
    }

    if (Option.isNone(value)) {
      return Option.some(
        "its value can't be read, so the default applies: it points at something the file doesn't hold, or at too much",
      );
    }

    if (name === "version") {
      if (Option.isNone(decodeVersion(value.value))) {
        return Option.some(`it must be a whole number, such as ${version}`);
      }

      return isLater
        ? Option.some(
            `this goodbots reads format ${version}: it ignores the settings it doesn't know`,
          )
        : Option.none();
    }

    if (name === "model") {
      return Option.isNone(decodeModel(value.value))
        ? Option.some("it must be provider/model, or a list of them, so the default applies")
        : Option.none();
    }

    return isLater ? Option.none() : Option.some("goodbots doesn't know this setting");
  };

  const warnings = Array.filterMap(fields, (field) =>
    Option.match(problemWith(field), {
      onNone: () => Result.failVoid,
      onSome: (message): Result.Result<Warning, void> =>
        Result.succeed({ field: field.name, line: field.line, message }),
    }),
  );

  const model = Option.flatMap(firstOf("model"), ({ value }) => Option.flatMap(value, decodeModel));

  return {
    model: Option.map(model, (names) => (String.isString(names) ? Array.of(names) : names)),
    warnings,
  };
};

/**
 * Settings read from `goodbots.yaml` on every call. A file over 1 MiB isn't read: History holds none that large.
 * Warnings go to the log when they change.
 */
export const layer = (options: Options) =>
  Layer.effect(
    Settings.Service,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const logged = yield* Ref.make("");
      const target = path.join(options.folder, file);

      const read = Effect.gen(function* () {
        const { size } = yield* fileSystem.stat(target);

        return size > WorkspaceAgents.maxBytes
          ? unusable("it is larger than 1 MiB, so every setting takes its default")
          : parse(yield* fileSystem.readFileString(target));
      }).pipe(
        Effect.catch((error) => Effect.succeed(unusable(`it can't be read: ${error.message}`))),
      );

      const current = Effect.gen(function* () {
        const { model, warnings } = yield* read;

        const lines = Array.join(
          Array.map(
            warnings,
            ({ field, line, message }) =>
              `${file}${line === undefined ? "" : ` line ${line}`}${field === undefined ? "" : `, ${field}`}: ${message}`,
          ),
          "\n",
        );

        if (lines !== (yield* Ref.getAndSet(logged, lines)) && lines !== "") {
          yield* Effect.logWarning(lines);
        }

        return { model: Option.getOrElse(model, () => Array.of(defaultModel)), warnings };
      });

      // Read once at start, so the log says what is wrong before the first turn.
      yield* current;

      return Settings.Service.of({ current });
    }),
  );

export * as WorkspaceSettings from "./settings.ts";
