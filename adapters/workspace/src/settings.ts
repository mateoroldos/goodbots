import { Settings } from "@goodbots/core/settings";
import { ThreadTools } from "@goodbots/core/thread-tools";
import { ToolSource } from "@goodbots/core/tool-source";
import type {
  Connection,
  ConnectionEdit,
  ConnectionId,
  WebReach,
} from "@goodbots/domain/connection";
import { ConnectionIdTaken, ConnectionNotFound, toolPrefix } from "@goodbots/domain/connection";
import { SaveRefused } from "@goodbots/domain/version";
import type { Settings as Install, Warning } from "@goodbots/domain/settings";
import { defaultKey, isUnclearKey, Rule } from "@goodbots/domain/rule";
import type { InstallRules } from "@goodbots/domain/rule";
import { defaultModel, Model } from "@goodbots/domain/settings";
import {
  Array,
  DateTime,
  Effect,
  Equal,
  FileSystem,
  Layer,
  Option,
  Order,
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
import { ConnectionLines } from "./connection-lines.ts";
import { WorkspaceConnections } from "./connections.ts";
import { SettingLine } from "./setting-line.ts";
import { SettingsFormat } from "./settings-format.ts";
import { Yaml } from "./yaml.ts";

export interface Options {
  /** The workspace folder; its settings are in `goodbots.yaml`. */
  readonly folder: string;
}

/** The settings file, as History names it. */
export const file = "goodbots.yaml";

/** The settings that take a word, so one that is also a rule, as in `titleModel: never`, is no lost rule. */
const takesWord = new Set(["version", "model", "titleModel", "transcribe", "timezone"]);

const decodeModel = Schema.decodeUnknownOption(Model);

/** `off`, or models as `model` names them. */
const decodeModelsOrOff = Schema.decodeUnknownOption(Schema.Union([Schema.Literal("off"), Model]));

const decodeZone = Schema.decodeUnknownOption(Schema.TimeZoneNamedFromString);

const decodeRule = Schema.decodeUnknownOption(Rule);

const noRules: InstallRules = {};
const unreadable: InstallRules = "unreadable";

/** What a file that sets nothing gives: every default. */
const nothing = {
  model: Option.none<Array.NonEmptyReadonlyArray<string>>(),
  isModelOpen: true,
  rules: noRules,
  connections: Array.empty<Connection>(),
};

/** The parser's errors whose words can quote the file, which may hold a secret. */
const quoting: ReadonlySet<ErrorCode> = new Set([
  "BAD_COLLECTION_TYPE",
  "BAD_DIRECTIVE",
  "BAD_DQ_ESCAPE",
  "TAG_RESOLVE_FAILED",
  "UNEXPECTED_TOKEN",
]);

/** Whether a setting's name can be repeated: words, as goodbots' own are. A secret written there has more in it. */
const isPlain = (name: string) => /^(?=.{1,24}$)[A-Za-z][a-z]*(?:[A-Z][a-z]+)*$/.test(name);

const loosest: Rule = "allow";

/** From the loosest rule to the strictest. */
const strictness = Rule.literals;

/**
 * The file as a whole is at fault, so every setting takes its default; but its rules are unreadable, not none, since
 * a `never` may be in the text goodbots can't read.
 */
const unusable = (
  message: string,
  {
    line,
    mayHoldSecret = false,
  }: { readonly line?: number; readonly mayHoldSecret?: boolean } = {},
) => ({
  ...nothing,
  isModelOpen: false,
  rules: unreadable,
  warnings: [
    { field: undefined, line, message, hidesRules: true, mayHoldSecret },
  ] satisfies ReadonlyArray<Warning>,
});

/**
 * What `text` sets, field by field, and what is wrong with it. A field goodbots can't use is left out, so it takes
 * its default; text that isn't YAML sets nothing. Of a setting written twice, the first applies. `ownTools` are the
 * names of your tools, which a rule can be for.
 */
export const parse = (text: string, ownTools: ReadonlySet<string> = new Set()) => {
  const lines = new LineCounter();

  const document = parseDocument(text, {
    lineCounter: lines,
    // A merge tagged `!!merge` has a symbol for a name. Untagged, it is a name like any other.
    resolveKnownTags: false,
    // A pretty one quotes the file over several lines.
    prettyErrors: false,
    // Its warnings, which it prints itself, quote the file.
    logLevel: "error",
  });

  // What is written twice has a warning of its own.
  const broken = document.errors.find(({ code }) => code !== "DUPLICATE_KEY");

  if (broken !== undefined) {
    return unusable(
      `it isn't YAML, so every setting takes its default${quoting.has(broken.code) ? "" : `: ${broken.message}`}`,
      { line: lines.linePos(broken.pos[0]).line, mayHoldSecret: true },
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
    return unusable("it must hold settings as `name: value` lines", { mayHoldSecret: true });
  }

  const fields = Array.filterMap(document.contents.items, ({ key, value }) =>
    isScalar(key)
      ? Result.succeed({
          name: `${key.value}`,
          value: Yaml.valueOf(document, value),
          line: key.range ? lines.linePos(key.range[0]).line : undefined,
        })
      : Result.failVoid,
  );

  const firstOf = (name: string) => Array.findFirst(fields, (field) => field.name === name);

  const isLater = Option.exists(
    Option.flatMap(firstOf("version"), ({ value }) => value),
    SettingsFormat.isLater,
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
          mayHoldSecret: !isLater,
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

    // A connection can have the name of a rule, and a word of its command can be one.
    if (isLater || name === "connections") {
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

  const { connections, warnings: unread } = WorkspaceConnections.read(document, lines);

  // The first `rules` block as written: a pointer to another block isn't read, so it gets a warning rather than no
  // rules.
  const section = Option.getOrUndefined(
    Array.findFirst(document.contents.items, ({ key }) => isScalar(key) && key.value === "rules"),
  )?.value;

  const pairs = isMap(section) ? section.items : [];

  // A line may hold any rule for any tool when it has a block or list in it, or a tool goodbots can't name, as a
  // pointer, a merge of another block, a rule where the tool should be, or a `*` that stands for no connection's.
  const [ruleLines, unplaced] = Array.partition(pairs, ({ key, value }) => {
    const tool = isScalar(key) ? `${key.value}` : undefined;
    const line = isNode(key) && key.range ? lines.linePos(key.range[0]).line : undefined;

    return tool === undefined ||
      tool === "<<" ||
      WorkspaceAgents.isRulesName(tool) ||
      isUnclearKey(tool) ||
      isCollection(value)
      ? Result.fail<Warning>({
          field: tool === undefined ? "rules" : `rules.${tool}`,
          line,
          message:
            "it must be one plain line for one tool, such as WebFetch: ask, or for one connection, such as linear__*: ask",
          hidesRules: true,
          mayHoldSecret: false,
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

  /** Whether a line for more than one tool can't be read: it may have been a `never` for them all. */
  const isWideLost = ({ tool, rule }: (typeof ruleLines)[number]) =>
    (tool === defaultKey || tool.endsWith("*")) &&
    Option.isNone(rule) &&
    strictest(tool) !== "never";

  const isKnown = (tool: string) =>
    tool === defaultKey ||
    ThreadTools.allNames.has(tool) ||
    ownTools.has(tool) ||
    Array.some(connections, ({ id }) => {
      const prefix = toolPrefix(id);

      // The service's own name for a tool may have characters goodbots changed: a line with one covers nothing.
      return (
        tool === `${prefix}*` ||
        (tool.startsWith(prefix) && tool !== prefix && ToolSource.isUsable(tool))
      );
    });

  // A later format may name tools of its own so.
  const miscased = (tool: string) =>
    isLater ? Option.none() : WorkspaceAgents.knownAs(tool, ownTools);

  const faulty = Array.filterMap(ruleLines, (written) => {
    const { tool, rule, line } = written;
    const known = miscased(tool);

    if (Option.isSome(known)) {
      return Result.succeed<Warning>({
        field: `rules.${tool}`,
        line,
        message: `it must be written ${known.value}`,
        hidesRules: true,
        mayHoldSecret: false,
      });
    }

    const isOnly = Array.filter(ruleLines, (other) => other.tool === tool).length === 1;

    // A later format may know more tools, and in a block with a line goodbots can't place, that line comes first.
    if (unplaced.length === 0 && !isLater && !isKnown(tool)) {
      return Result.succeed<Warning>({
        field: `rules.${tool}`,
        line,
        message: WorkspaceAgents.noTool,
        hidesRules: false,
        mayHoldSecret: false,
      });
    }

    if (Option.isSome(rule) && isOnly) {
      return Result.failVoid;
    }

    if (isWideLost(written)) {
      return Result.succeed<Warning>({
        field: `rules.${tool}`,
        line,
        message: "it must be allow, ask-after-outside, ask or never",
        hidesRules: true,
        mayHoldSecret: false,
      });
    }

    return Result.succeed<Warning>({
      field: `rules.${tool}`,
      line,
      message: Option.isSome(rule)
        ? "it is written twice, so the strictest line applies"
        : "it must be allow, ask-after-outside, ask or never, so it counts as ask",
      hidesRules: false,
      mayHoldSecret: false,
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

    // `WorkspaceConnections` says what is wrong there.
    if (name === "connections") {
      return Option.none();
    }

    if (Option.exists(firstOf(name), (first) => first !== field)) {
      return Option.some("it is set twice: the first one applies");
    }

    if (Option.isNone(value)) {
      return Option.some(
        "its value can't be read, so the default applies: it points at something the file doesn't hold, or at too much",
      );
    }

    // Every setting has its check here, or this doesn't compile.
    const problems: Record<SettingsFormat.Name, () => string | undefined> = {
      version: () => {
        if (!SettingsFormat.isVersion(value.value)) {
          return `it must be a whole number, such as ${SettingsFormat.version}`;
        }

        return isLater
          ? `this goodbots reads format ${SettingsFormat.version}: it ignores the settings it doesn't know`
          : undefined;
      },
      model: () =>
        Option.isNone(decodeModel(value.value))
          ? "it must be provider/model, or a list of them, so the default applies"
          : undefined,
      titleModel: () =>
        Option.isNone(decodeModelsOrOff(value.value))
          ? "it must be off, provider/model, or a list of them, so a thread's agent's own models name it"
          : undefined,
      transcribe: () =>
        Option.isNone(decodeModelsOrOff(value.value))
          ? "it must be off, provider/model, or a list of them, so a provider with a key writes out recordings"
          : undefined,
      timezone: () =>
        Option.isNone(decodeZone(value.value))
          ? "it must be a time zone's name, such as Europe/Madrid, so new schedules take this machine's"
          : undefined,
      // `hiddenIn` says what is wrong with a block of rules.
      rules: () => undefined,
      connections: () => undefined,
    };

    if (SettingsFormat.isName(name)) {
      return Option.fromUndefinedOr(problems[name]());
    }

    return isLater ? Option.none() : Option.some("goodbots doesn't know this setting");
  };

  const wrong = Array.filterMap(fields, (field) => {
    const hidden = hiddenIn(field);

    // A secret can be there, such as a connection written too far left, and its name can be one.
    const isUnknown = !isLater && !SettingsFormat.isName(field.name);

    return Option.match(
      Option.orElse(hidden, () => problemWith(field)),
      {
        onNone: () => Result.failVoid,
        onSome: (message): Result.Result<Warning, void> =>
          Result.succeed({
            field: isUnknown && !isPlain(field.name) ? undefined : field.name,
            line: field.line,
            message,
            hidesRules: Option.isSome(hidden),
            mayHoldSecret: isUnknown,
          }),
      },
    );
  });

  // As you meet them reading down the file.
  const warnings = Array.sortWith(
    [...wrong, ...unnamed, ...unplaced, ...faulty, ...unread],
    ({ line = 0 }) => line,
    Order.Number,
  );

  const model = Option.flatMap(firstOf("model"), ({ value }) => Option.flatMap(value, decodeModel));

  /** `off`, or the models that do what `name` sets. */
  const modelsOrOff = (name: "titleModel" | "transcribe") =>
    Option.map(
      Option.flatMap(firstOf(name), ({ value }) => Option.flatMap(value, decodeModelsOrOff)),
      (written) => (written === "off" || !String.isString(written) ? written : Array.of(written)),
    );

  const timezone = Option.flatMap(firstOf("timezone"), ({ value }) =>
    Option.flatMap(value, decodeZone),
  );

  return {
    ...Option.match(timezone, { onNone: () => ({}), onSome: (zone) => ({ timezone: zone }) }),
    ...Option.match(modelsOrOff("titleModel"), {
      onNone: () => ({}),
      onSome: (titleModel): Pick<Install, "titleModel"> => ({ titleModel }),
    }),
    ...Option.match(modelsOrOff("transcribe"), {
      onNone: () => ({}),
      onSome: (transcribe): Pick<Install, "transcribe"> => ({ transcribe }),
    }),
    connections,
    isModelOpen: Option.isNone(firstOf("model")),
    model: Option.map(model, (names) => (String.isString(names) ? Array.of(names) : names)),
    rules: Array.some(warnings, ({ hidesRules }) => hidesRules)
      ? unreadable
      : Record.fromEntries(Array.map(ruleLines, ({ tool }) => [tool, strictest(tool)])),
    warnings,
  };
};

const refused = (reason: string) => new SaveRefused({ reason });

/** Text goodbots can write back byte for byte, a mark at its start included. */
const decodeText = Option.liftThrowable((bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
);

/** A warning with its place: "goodbots.yaml line 4, connections.notes: it is written twice". */
export const placed = ({ field, line, message }: Pick<Warning, "field" | "line" | "message">) =>
  `${file}${line === undefined ? "" : ` line ${line}`}${field === undefined ? "" : `, ${field}`}: ${message}`;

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

        if (size > WorkspaceAgents.maxBytes) {
          return unusable("it is larger than 1 MiB, so every setting takes its default");
        }

        const ownTools = yield* WorkspaceAgents.ownToolNames(options.folder).pipe(
          Effect.provideService(FileSystem.FileSystem, fileSystem),
          Effect.provideService(Path.Path, path),
        );

        return parse(yield* fileSystem.readFileString(target), ownTools);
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
            ({ field, line, message, hidesRules, mayHoldSecret }) =>
              `${placed({ field, line, message })}${hidesRules ? ". Every tool asks until it is fixed." : ""}${mayHoldSecret ? ". If a secret is there, take it out and make a new one. Until this is fixed, goodbots saves no version of the file, as a version is for good." : ""}`,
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

      /** What `goodbots.yaml` holds, a mark at its start included, and the file it is when it is a link. */
      const opened = Effect.gen(function* () {
        const real = yield* fileSystem.realPath(target);

        return { real, text: decodeText(yield* fileSystem.readFile(real)) };
      }).pipe(
        Effect.catchReason("PlatformError", "NotFound", () =>
          Effect.succeed({ real: target, text: Option.some("") }),
        ),
        Effect.mapError(() => refused(`goodbots can't read ${file}.`)),
      );

      /** Writes what `edit` makes of the file, whole, and moves it into place in one step. */
      const write = Effect.fnUntraced(function* <E>(
        edit: (text: string) => Effect.Effect<string, E | SaveRefused>,
      ) {
        const before = yield* opened;

        const text = yield* Effect.mapError(Effect.fromOption(before.text), () =>
          refused(`${file} holds something that isn't UTF-8 text.`),
        );

        // Every tool asks while it is empty. A line in it would end that, though the rules it had are still lost.
        if (String.isEmpty(String.trim(text))) {
          return yield* refused(
            `${file} is empty or gone, so every tool asks. Bring your rules back, or start it with \`version: 1\`.`,
          );
        }

        const next = yield* edit(text);

        const cannotWrite = () =>
          refused(
            `goodbots may not write ${before.real}. Let the user goodbots runs as change it.`,
          );

        yield* Effect.mapError(fileSystem.access(before.real, { writable: true }), cannotWrite);

        yield* Effect.gen(function* () {
          const { mode } = yield* fileSystem.stat(before.real);

          const temporary = yield* fileSystem.makeTempDirectoryScoped({
            directory: path.dirname(before.real),
            prefix: ".goodbots-",
          });

          const written = path.join(temporary, file);

          yield* fileSystem.writeFileString(written, next);
          yield* fileSystem.chmod(written, mode & 0o777);

          if (!Equal.equals(yield* opened, before)) {
            return yield* refused(`${file} changed meanwhile, so nothing was saved. Try again.`);
          }

          yield* fileSystem.rename(written, before.real);
        }).pipe(Effect.catchTag("PlatformError", () => Effect.fail(cannotWrite())));
      }, Effect.scoped);

      const addConnection = Effect.fn("Settings.addConnection")(
        (id: ConnectionId, reach: WebReach) =>
          write((text) =>
            ConnectionLines.has(text, id)
              ? Effect.fail(new ConnectionIdTaken({ connectionId: id }))
              : Effect.mapError(Effect.fromResult(ConnectionLines.added(text, id, reach)), refused),
          ),
      );

      const changeConnection = Effect.fn("Settings.changeConnection")(
        (id: ConnectionId, change: ConnectionEdit) =>
          write((text) =>
            Array.some(parse(text).connections, (one) => one.id === id)
              ? Effect.mapError(
                  Effect.fromResult(ConnectionLines.changed(text, id, change)),
                  refused,
                )
              : Effect.fail(new ConnectionNotFound({ connectionId: id })),
          ),
      );

      /** Writes `name: value`, when that line alone changes: a file written in an unusual way isn't goodbots' to rearrange. */
      const setLine = (
        name: "model" | "timezone",
        value: string,
        isSet: (after: ReturnType<typeof parse>) => boolean,
      ) =>
        write((text) => {
          const before = parse(text);
          const next = Option.getOrUndefined(SettingLine.written(text, name, value));

          if (next === undefined) {
            return refused(
              `${file} doesn't name one ${name} on a line of its own. Write \`${name}: ${value}\` there yourself.`,
            );
          }

          const after = parse(next);

          return isSet(after) &&
            Equal.equals(after.rules, before.rules) &&
            Equal.equals(after.connections, before.connections)
            ? Effect.succeed(next)
            : refused(`goodbots can't write in this ${file}. Add \`${name}: ${value}\` yourself.`);
        });

      const chooseModel = Effect.fn("Settings.chooseModel")((model: string) =>
        setLine("model", model, (after) => Equal.equals(after.model, Option.some(Array.of(model)))),
      );

      const setTimezone = Effect.fn("Settings.setTimezone")((timezone: DateTime.TimeZone.Named) =>
        setLine(
          "timezone",
          DateTime.zoneToString(timezone),
          (after) => "timezone" in after && Equal.equals(after.timezone, timezone),
        ),
      );

      // Read once at start, so the log says what is wrong before the first turn.
      yield* current;

      return Settings.Service.of({
        current,
        addConnection,
        changeConnection,
        chooseModel,
        setTimezone,
      });
    }),
  );

export * as WorkspaceSettings from "./settings.ts";
