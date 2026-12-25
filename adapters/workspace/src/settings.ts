import { Settings } from "@goodbots/core/settings";
import { ThreadTools } from "@goodbots/core/thread-tools";
import type { Settings as Install, Warning } from "@goodbots/domain/settings";
import { defaultKey, Rule } from "@goodbots/domain/rule";
import type { InstallRules } from "@goodbots/domain/rule";
import { defaultModel, Model } from "@goodbots/domain/settings";
import {
  Array,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record,
  Ref,
  Result,
  Schema,
  String,
} from "effect";
import type { ErrorCode } from "yaml";
import { isCollection, isMap, isNode, isScalar, LineCounter, parseDocument } from "yaml";
import { WorkspaceAgents } from "./agents.ts";

export interface Options {
  /** The workspace folder; its settings are in `goodbots.yaml`. */
  readonly folder: string;
}

/** The settings file, as History names it. */
export const file = "goodbots.yaml";

/** The format this goodbots writes. A file with a later one is read as far as this goodbots knows it. */
const version = 1;

/** The settings that take a word, so one that is also a rule, as in `titleModel: never`, is no lost rule. */
const takesWord = new Set(["version", "model", "titleModel"]);

const decodeModel = Schema.decodeUnknownOption(Model);

/** `off`, or models as `model` names them. */
const decodeTitleModel = Schema.decodeUnknownOption(Schema.Union([Schema.Literal("off"), Model]));

const decodeVersion = Schema.decodeUnknownOption(
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
);

/** A value as YAML gives it, whatever it is. */
const decodeValue = Schema.decodeUnknownSync(Schema.Unknown);

const decodeRule = Schema.decodeUnknownOption(Rule);

const noRules: InstallRules = {};
const unreadable: InstallRules = "unreadable";

/** What a file that sets nothing gives: every default. */
const nothing = {
  model: Option.none<Array.NonEmptyReadonlyArray<string>>(),
  isModelOpen: true,
  rules: noRules,
};

/** How goodbots writes `default` or a tool that `name` has in another case, as `webfetch`: its rule covers nothing. */
const knownAs = (name: string) =>
  Array.findFirst(
    [defaultKey, ...ThreadTools.allNames],
    (known) => known !== name && known.toLowerCase() === name.toLowerCase(),
  );

/** The parser's errors whose words can quote the file, which may hold a secret. */
const quoting: ReadonlySet<ErrorCode> = new Set([
  "BAD_COLLECTION_TYPE",
  "BAD_DIRECTIVE",
  "BAD_DQ_ESCAPE",
  "TAG_RESOLVE_FAILED",
  "UNEXPECTED_TOKEN",
]);

const loosest: Rule = "allow";

/** From the loosest rule to the strictest. */
const strictness = Rule.literals;

/**
 * The file as a whole is at fault, so every setting takes its default; but its rules are unreadable, not none, since
 * a `never` may be in the text goodbots can't read.
 */
const unusable = (message: string, line?: number) => ({
  ...nothing,
  isModelOpen: false,
  rules: unreadable,
  warnings: [
    { field: undefined, line, message, hidesRules: true },
  ] satisfies ReadonlyArray<Warning>,
});

/**
 * What `text` sets, field by field, and what is wrong with it. A field goodbots can't use is left out, so it takes
 * its default; text that isn't YAML sets nothing. Of a setting written twice, the first applies.
 */
const parse = (text: string) => {
  const lines = new LineCounter();

  const document = parseDocument(text, {
    lineCounter: lines,
    uniqueKeys: false,
    // A merge tagged `!!merge` has a symbol for a name. Untagged, it is a name like any other.
    resolveKnownTags: false,
    // A pretty one quotes the file over several lines.
    prettyErrors: false,
  });

  const [broken] = document.errors;

  if (broken !== undefined) {
    return unusable(
      `it isn't YAML, so every setting takes its default${quoting.has(broken.code) ? "" : `: ${broken.message}`}`,
      lines.linePos(broken.pos[0]).line,
    );
  }

  // goodbots writes `version:` there, so an empty file is one being written, or one emptied by mistake.
  if (String.isEmpty(String.trim(text))) {
    return unusable("it is empty, so every setting takes its default");
  }

  if (document.contents === null) {
    return { ...nothing, warnings: [] };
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

  const unnamed = Array.filterMap(document.contents.items, ({ key }) =>
    isScalar(key)
      ? Result.failVoid
      : Result.succeed<Warning>({
          field: undefined,
          line: isNode(key) && key.range ? lines.linePos(key.range[0]).line : undefined,
          message: isLater
            ? "a setting whose name isn't plain text is ignored"
            : "a setting whose name isn't plain text may be a rule",
          hidesRules: !isLater,
        }),
  );

  /**
   * Why a setting may hold rules goodbots would lose: they are under another name, as `Rules:`, or outside their block,
   * as a tool's line without its indent. A later format may use the same words for settings of its own. What can't be
   * read may hold a rule, unless it should be a word.
   */
  const strayIn = ({ name, value }: (typeof fields)[number]) => {
    const looksLike =
      "it looks like it holds rules, and goodbots reads them only in the rules: block";

    if (isLater) {
      return Option.none();
    }

    if (WorkspaceAgents.isRulesName(name)) {
      return Option.some(looksLike);
    }

    if (
      takesWord.has(name) &&
      Option.match(value, { onNone: () => true, onSome: String.isString })
    ) {
      return Option.none();
    }

    // Looking through a block that holds itself throws.
    return Option.match(Option.flatMap(value, Option.liftThrowable(WorkspaceAgents.holdsRule)), {
      onNone: () => Option.some("its value can't be read, so it may hold a rule"),
      onSome: (holdsRule) => (holdsRule ? Option.some(looksLike) : Option.none()),
    });
  };

  // The first `rules` block as written: a pointer to another block isn't read, so it gets a warning rather than no
  // rules.
  const section = Option.getOrUndefined(
    Array.findFirst(document.contents.items, ({ key }) => isScalar(key) && key.value === "rules"),
  )?.value;

  const pairs = isMap(section) ? section.items : [];

  // A line may hold any rule for any tool when it has a block or list in it, or a tool goodbots can't name, as a
  // pointer, a merge of another block, or a rule where the tool should be.
  const [ruleLines, unplaced] = Array.partition(pairs, ({ key, value }) => {
    const tool = isScalar(key) ? `${key.value}` : undefined;
    const line = isNode(key) && key.range ? lines.linePos(key.range[0]).line : undefined;

    return tool === undefined ||
      tool === "<<" ||
      WorkspaceAgents.isRulesName(tool) ||
      isCollection(value)
      ? Result.fail<Warning>({
          field: tool === undefined ? "rules" : `rules.${tool}`,
          line,
          message: "it must be one plain line for one tool, such as WebFetch: ask",
          hidesRules: true,
        })
      : Result.succeed({
          tool,
          // A line goodbots can't read asks: leaving it out would drop a `never` without a word.
          rule: decodeRule(isScalar(value) ? value.value : undefined),
          line,
        });
  });

  // Of two lines for one tool, the strictest applies.
  const strictest = (tool: string) =>
    Array.reduce(
      Array.filter(ruleLines, (line) => line.tool === tool),
      loosest,
      (rule: Rule, line) => {
        const next = Option.getOrElse(line.rule, (): Rule => "ask");

        return strictness.indexOf(rule) > strictness.indexOf(next) ? rule : next;
      },
    );

  // A default goodbots can't read may have been a `never` for every tool, and one that asks covers only some.
  const isDefaultRead =
    strictest(defaultKey) === "never" ||
    !Array.some(ruleLines, ({ tool, rule }) => tool === defaultKey && Option.isNone(rule));

  // A later format may name tools of its own so.
  const miscased = (tool: string) => (isLater ? Option.none() : knownAs(tool));

  const faulty = Array.filterMap(ruleLines, ({ tool, rule, line }) => {
    const known = miscased(tool);

    if (Option.isSome(known)) {
      return Result.succeed<Warning>({
        field: `rules.${tool}`,
        line,
        message: `it must be written ${known.value}`,
        hidesRules: true,
      });
    }

    const isOnly = Array.filter(ruleLines, (other) => other.tool === tool).length === 1;

    // A later format may know more tools, and in a block with a line goodbots can't place, that line comes first.
    if (
      unplaced.length === 0 &&
      !isLater &&
      tool !== defaultKey &&
      !ThreadTools.allNames.has(tool)
    ) {
      return Result.succeed<Warning>({
        field: `rules.${tool}`,
        line,
        message: WorkspaceAgents.noTool,
        hidesRules: false,
      });
    }

    if (Option.isSome(rule) && isOnly) {
      return Result.failVoid;
    }

    if (tool === defaultKey && !isDefaultRead && Option.isNone(rule)) {
      return Result.succeed<Warning>({
        field: `rules.${tool}`,
        line,
        message: "it must be allow, ask-after-outside, ask or never",
        hidesRules: true,
      });
    }

    return Result.succeed<Warning>({
      field: `rules.${tool}`,
      line,
      message: Option.isSome(rule)
        ? "it is written twice, so the strictest line applies"
        : "it must be allow, ask-after-outside, ask or never, so it counts as ask",
      hidesRules: false,
    });
  });

  /** Why a field may hold rules goodbots can't tell, when it may. */
  const hiddenIn = (field: (typeof fields)[number]) => {
    if (field.name !== "rules") {
      return strayIn(field);
    }

    if (Option.exists(firstOf("rules"), (first) => first !== field)) {
      return Option.some("it is written twice, and goodbots reads rules only in one block");
    }

    return section === undefined || isMap(section) || (isScalar(section) && section.value === null)
      ? Option.none()
      : Option.some("it must hold one plain line per tool, such as WebFetch: ask");
  };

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

    if (name === "titleModel") {
      return Option.isSome(decodeTitleModel(value.value))
        ? Option.none()
        : Option.some(
            "it must be off, provider/model, or a list of them, so a thread's agent's own models name it",
          );
    }

    return isLater || name === "rules"
      ? Option.none()
      : Option.some("goodbots doesn't know this setting");
  };

  const wrong = Array.filterMap(fields, (field) => {
    const hidden = hiddenIn(field);

    return Option.match(
      Option.orElse(hidden, () => problemWith(field)),
      {
        onNone: () => Result.failVoid,
        onSome: (message): Result.Result<Warning, void> =>
          Result.succeed({
            field: field.name,
            line: field.line,
            message,
            hidesRules: Option.isSome(hidden),
          }),
      },
    );
  });

  const warnings = [...wrong, ...unnamed, ...unplaced, ...faulty];

  const model = Option.flatMap(firstOf("model"), ({ value }) => Option.flatMap(value, decodeModel));

  const titleModel = Option.flatMap(firstOf("titleModel"), ({ value }) =>
    Option.flatMap(value, decodeTitleModel),
  );

  return {
    ...Option.match(titleModel, {
      onNone: () => ({}),
      onSome: (written): Pick<Install, "titleModel"> => ({
        titleModel: written === "off" || !String.isString(written) ? written : Array.of(written),
      }),
    }),
    isModelOpen: Option.isNone(firstOf("model")),
    model: Option.map(model, (names) => (String.isString(names) ? Array.of(names) : names)),
    rules: Array.some(warnings, ({ hidesRules }) => hidesRules)
      ? unreadable
      : Record.fromEntries(Array.map(ruleLines, ({ tool }) => [tool, strictest(tool)])),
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
        Effect.catchReason("PlatformError", "NotFound", () =>
          Effect.succeed(unusable("it is missing, so every setting takes its default")),
        ),
        Effect.catch(({ reason }) =>
          Effect.succeed(
            unusable(`it can't be read (${reason._tag}), so every setting takes its default`),
          ),
        ),
      );

      const current = Effect.gen(function* () {
        const { model, warnings, ...rest } = yield* read;

        const lines = Array.join(
          Array.map(
            warnings,
            ({ field, line, message, hidesRules }) =>
              `${file}${line === undefined ? "" : ` line ${line}`}${field === undefined ? "" : `, ${field}`}: ${message}${hidesRules ? ". Every tool asks until it is fixed." : ""}`,
          ),
          "\n",
        );

        if (lines !== (yield* Ref.getAndSet(logged, lines)) && lines !== "") {
          yield* Effect.logWarning(lines);
        }

        return {
          model: Option.getOrElse(model, () => Array.of(defaultModel)),
          ...rest,
          warnings,
        };
      });

      // Read once at start, so the log says what is wrong before the first turn.
      yield* current;

      return Settings.Service.of({ current });
    }),
  );

export * as WorkspaceSettings from "./settings.ts";
