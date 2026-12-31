import { isToolFile } from "@goodbots/tool/tool-file";
import { Agents } from "@goodbots/core/agents";
import { ThreadTools } from "@goodbots/core/thread-tools";
import type { AgentDraft, AgentPart } from "@goodbots/domain/agent";
import { Agent, AgentChanged, AgentId, AgentIdTaken, AgentNotFound } from "@goodbots/domain/agent";
import { Face } from "@goodbots/domain/face";
import { SaveRefused } from "@goodbots/domain/version";
import type { RuleChange } from "@goodbots/domain/rule";
import { connectionKeyOf, defaultKey, isUnclearKey, Rule } from "@goodbots/domain/rule";
import {
  Array,
  Effect,
  Equal,
  FileSystem,
  Layer,
  Option,
  Path,
  Predicate,
  Record,
  Ref,
  Result,
  Schedule,
  Schema,
  SchemaIssue,
  Stream,
  String,
  Struct,
} from "effect";
import { hash } from "node:crypto";
import { constants, open } from "node:fs/promises";
import {
  isAlias,
  isMap,
  isScalar,
  parse as parseYaml,
  parseDocument,
  stringify,
  YAMLError,
} from "yaml";
import type { ParsedNode } from "yaml";
import { WorkspaceFace } from "./face.ts";

export interface Options {
  /** The workspace folder; agents live in its `agents/` folder. */
  readonly folder: string;
}

/** The history holds text: a larger file is left out of it, so the agent reader leaves it out too. */
export const maxBytes = 1024 * 1024;

/** Why the reader leaves a file in `agents/` out: `why` is for you, on the page and in the log, and `cause` for the log. */
class Skipped extends Schema.TaggedError<Skipped, { readonly brand: unique symbol }>()(
  "WorkspaceAgents.Skipped",
  { why: Schema.String, cause: Schema.optionalKey(Schema.Defect()) },
) {}

const isAgentId = Schema.decodeUnknownEffect(AgentId);

const idRule =
  "its name isn't an agent id: lowercase letters and digits, in words joined by single dashes, such as trip-planner.md";

const notPlain = "an agent is a plain file of at most 1 MiB, not a link or a folder";

/**
 * The text of the file at `target`, when a version can hold it as read: a plain file, itself and not a link to one, of
 * at most 1 MiB. The file is opened once, without following a link or waiting on a pipe, and what was opened is what
 * is checked and read, so a file swapped or grown meanwhile is never read past the cap.
 */
const readPlain = (target: string) =>
  Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK),
      catch: (cause) =>
        cause instanceof Error && "code" in cause && cause.code === "ELOOP"
          ? new Skipped({ why: notPlain })
          : new Skipped({ why: "opening it failed; goodbots may lack the permission", cause }),
    }),
    (handle) =>
      Effect.tryPromise({
        try: async () => {
          const info = await handle.stat();
          const buffer = Buffer.alloc(Math.min(info.size, maxBytes) + 1);
          let length = 0;

          while (info.isFile() && length < buffer.length) {
            const { bytesRead } = await handle.read(buffer, length, buffer.length - length);

            if (bytesRead === 0) {
              break;
            }

            length += bytesRead;
          }

          return info.isFile() && length <= maxBytes && length <= info.size
            ? Option.some(buffer.toString("utf8", 0, length))
            : Option.none();
        },
        catch: (cause) => new Skipped({ why: "reading it failed", cause }),
      }),
    (handle) => Effect.promise(() => handle.close()),
  ).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.catchTag("NoSuchElementError", () => Effect.fail(new Skipped({ why: notPlain }))),
  );

/** The mark some editors put at the start of a file is no part of it. */
const frontMatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

/** A value as YAML gives it, whatever it is. */
const decodeValue = Schema.decodeUnknownSync(Schema.Unknown);

/** Whether two names in the front matter may be one: read, `1` and `"1"` are, and a pointer can stand for any other. */
const isSameKey = (one: ParsedNode, other: ParsedNode) =>
  isAlias(one) ||
  isAlias(other) ||
  (isScalar(one) && isScalar(other) && `${one.value}` === `${other.value}`);

/** The file names the agent, so its front matter holds the rest. A face is read on its own, as far as it can be. */
const decodeFields = Schema.decodeUnknownEffect(Agent.mapFields(Struct.omit(["id", "face"])));

/** The lines a file can have. */
const lineNames = Struct.keys(Struct.omit(Agent.fields, ["id"]));

const known: ReadonlyArray<string> = lineNames;

const Lines = Schema.Record(Schema.String, Schema.Unknown);

const decodeLines = Schema.decodeUnknownEffect(Lines);

const RuleWord = Schema.String.check(
  Schema.isPattern(new RegExp(`^(${Array.join(Rule.literals, "|")})$`, "i")),
);

/** Whether a line's name says it holds rules: `rules`, a near miss such as `Rules`, or a rule, as in `never: [WebFetch]`. */
export const isRulesName = (name: string) => /^rules?$/i.test(name) || Schema.is(RuleWord)(name);

/**
 * Whether a line's value is a rule, in any case, or a block or list with one somewhere in it, as a name or a
 * value. Throws for one too deep to look through, as one that holds itself.
 */
export const holdsRule: Predicate.Predicate<unknown> = Schema.is(
  Schema.Union([
    RuleWord,
    Lines.check(
      Schema.makeFilter((lines) =>
        Array.some(
          Record.toEntries(lines),
          ([name, value]) => isRulesName(name) || holdsRule(value),
        ),
      ),
    ),
    Schema.Array(Schema.Unknown).check(Schema.makeFilter((items) => Array.some(items, holdsRule))),
  ]),
);

/** The names your tools have by their files, whether or not each loads. `folder` is the workspace's. */
export const ownToolNames = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  // A folder that isn't there, or can't be read, names none.
  const entries = yield* Effect.orElseSucceed(
    fileSystem.readDirectoryEntries(path.join(folder, "tools")),
    () => [],
  );

  return new Set(
    Array.map(Array.filter(entries, isToolFile), ({ name }) => path.basename(name, ".ts")),
  );
});

/**
 * How goodbots writes `default` or a tool that `name` has in another case, as `webfetch`: its rule covers nothing.
 * A tool of yours can be `forget`, and always has a lowercase name: a rule for that covers it.
 */
export const knownAs = (name: string, ownTools: ReadonlySet<string>) =>
  ownTools.has(name) && name === name.toLowerCase()
    ? Option.none()
    : Array.findFirst(
        [defaultKey, ...ThreadTools.allNames],
        (known) => known !== name && known.toLowerCase() === name.toLowerCase(),
      );

const decodeFace = Schema.decodeUnknownEffect(
  Schema.Struct({ face: Schema.optionalKey(Schema.Unknown) }),
);

/** Why YAML can't read a front matter, by line. Its own words quote the lines around it, so they stay out of the log. */
const notYaml = (cause: unknown) => {
  if (!(cause instanceof YAMLError) || cause.linePos === undefined) {
    return new Skipped({
      why: "one of its pointers, such as *name, leads to nothing goodbots can read there",
      cause,
    });
  }

  // The front matter starts on the file's second line.
  const line = cause.linePos[0].line + 1;

  return new Skipped({
    why:
      cause.code === "DUPLICATE_KEY"
        ? `its line ${line} has the same name as a line above it, or a pointer that could be the same`
        : `YAML stops making sense at its line ${line}: look there, above it and just below for a tab, a wrong indent, or a missing quote, bracket or space after a colon`,
  });
};

/**
 * What a front matter says. Throws on a line written twice: reading only the last could drop a `never` without a word. A
 * merge, `<<`, could too, and so could a block tagged `!!omap` or `!!set`: untagged, neither reads as rules. Throws too on
 * a pointer to a block that holds it, which has no end to read to.
 */
const readHeader = (header: string) => {
  const read = decodeValue(
    parseYaml(header, { resolveKnownTags: false, uniqueKeys: isSameKey, logLevel: "error" }),
  );

  JSON.stringify(read);

  return read;
};

const issuesOf = SchemaIssue.makeFormatterStandardSchemaV1();

/** What a line goodbots can't use must hold. Without a name, no other line counts. */
const wanted = new Map<unknown, string>([
  ["model", "its model must be provider/model, or a list of them, with no space at either end"],
  ["steps", "its steps must be a whole number, 1 or more"],
  ["rules", "its rules must be one `Tool: rule` line per tool"],
]);

const misread = ({ issue }: Schema.SchemaError) => {
  const [field, tool] = issuesOf(issue).issues[0]?.path ?? [];

  return tool !== undefined && field === "rules"
    ? `its rule for ${globalThis.String(tool)} must be allow, ask-after-outside, ask or never`
    : (wanted.get(field) ??
        "it needs a line name: with the agent's name, as text with no space at either end");
};

/**
 * `agents/<id>.md`: YAML front matter between `---` lines, with `name` and optionally `face`, `model`, `steps` and
 * `rules`, then the instructions. `faults` is what it says that goodbots doesn't know: a line, or part of its face. But
 * an unknown line that holds a rule fails, as `Rules:` does, and so does a rule for a tool in another case: run without
 * it, the agent could lose a `never`. `ownTools` are the names of your tools.
 */
const parse = (id: AgentId, content: string, ownTools: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const matched = frontMatter.exec(content);

    if (matched === null) {
      return yield* new Skipped({
        why: "it must start with a line ---, then a line name: with the agent's name, then another line ---",
      });
    }

    const [, header = "", body = ""] = matched;

    const fields = yield* Effect.try({ try: () => readHeader(header), catch: notYaml });

    const lines = Record.toEntries(yield* decodeLines(fields));
    const unknown = Array.filter(lines, ([name]) => !known.includes(name));

    // A rule can be under `face:` by a wrong indent.
    const misplaced = Array.findFirst(
      lines,
      ([name, value]) =>
        (!known.includes(name) && (isRulesName(name) || holdsRule(value))) ||
        (name === "face" && holdsRule(value)),
    );

    if (Option.isSome(misplaced)) {
      const [name] = misplaced.value;

      return yield* new Skipped({
        why: `its line ${name} looks like it holds rules, and goodbots reads those only in the block named rules`,
      });
    }

    const { face, faults } = WorkspaceFace.parse((yield* decodeFace(fields)).face);
    const agent: Agent = { id, ...(yield* decodeFields(fields)), ...(face && { face }) };
    const unclear = Array.findFirst(Record.keys(agent.rules ?? {}), isUnclearKey);

    if (Option.isSome(unclear)) {
      return yield* new Skipped({
        why: `its rule for ${unclear.value} may cover any tool: a * stands only for a connection's tools, as in linear__*`,
      });
    }

    const miscased = Array.findFirst(Record.keys(agent.rules ?? {}), (tool) =>
      Option.map(knownAs(tool, ownTools), (written) => ({ tool, written })),
    );

    if (Option.isSome(miscased)) {
      const { tool, written } = miscased.value;

      return yield* new Skipped({ why: `its line ${tool} must be named ${written}` });
    }

    return {
      agent,
      instructions: instructionsIn(body),
      faults: [
        ...Array.map(
          unknown,
          ([name]) => `${name}: goodbots doesn't know this line, so it does nothing`,
        ),
        ...faults,
      ],
    };
  }).pipe(
    Effect.mapError((cause) =>
      Predicate.isTagged(cause, "WorkspaceAgents.Skipped")
        ? cause
        : new Skipped({ why: misread(cause), cause }),
    ),
  );

const instructionsIn = (body: string) => String.trim(body.replaceAll("\r\n", "\n"));

const linesOf = Option.liftThrowable((header: string) =>
  Schema.decodeUnknownSync(Lines)(readHeader(header)),
);

/** What each part of an agent's file says, whether or not goodbots can use it. Spacing says nothing, as in what a version shows. */
const partsOf = (content: string): Option.Option<Readonly<Record<string, unknown>>> =>
  Option.gen(function* () {
    const [, header = "", body = ""] = yield* Option.fromNullishOr(frontMatter.exec(content));

    return {
      ...(yield* linesOf(header)),
      instructions: instructionsIn(body).replaceAll(/\s+/g, " "),
    };
  });

/** The parts that say something else in `after` than in `before`, two states of an agent's file. None when either can't be read. */
export const changedParts = (before: string, after: string): ReadonlyArray<AgentPart> =>
  Option.match(Option.all([partsOf(before), partsOf(after)]), {
    onNone: () => [],
    onSome: ([was, is]) =>
      Array.filter(
        [...lineNames, "instructions" as const],
        (part) => !Equal.equals(Record.get(was, part), Record.get(is, part)),
      ),
  });

/** A new agent's file, which `parse` reads back as `draft`. */
const written = ({ name, face, instructions }: AgentDraft) =>
  `---\n${stringify({ name, ...(face && { face }) }, { lineWidth: 0 })}---\n\n${String.trim(instructions)}\n`;

const digestOf = (content: string) => hash("sha256", content);

/** Every part a face can have, as a file names them. */
const faceParts = Struct.keys(Face.fields);

/**
 * `content`, an agent's file that `parse` reads as `opened`, with `draft` in it. What the draft doesn't change stays: the
 * other fields, the comments, and what a face says that goodbots can't draw. Changing a field can space the others
 * anew. None when a change would reach further than what it changes.
 */
const edited = (content: string, opened: AgentDraft, draft: AgentDraft) => {
  const [, header = "", body = ""] = frontMatter.exec(content) ?? [];
  const isSameName = opened.name === draft.name;
  const isSameFace = Equal.equals(opened.face, draft.face);

  // An id with more digits than a number holds would come back rounded.
  const fields = parseDocument(header, { intAsBigInt: true });
  const name = fields.get("name", true);
  const face = fields.get("face", true);

  // Other fields can point to an anchor. Text that isn't UTF-8 was read with its bytes replaced.
  if ((isScalar(name) && name.anchor !== undefined && !isSameName) || content.includes("\uFFFD")) {
    return Option.none();
  }

  if (!isSameName) {
    fields.set("name", draft.name);
  }

  if (!isSameFace && draft.face === undefined) {
    fields.delete("face");
  } else if (!isSameFace && isMap(face)) {
    for (const part of faceParts) {
      const choice = draft.face?.[part];

      // Unchanged, or one goodbots can't draw: `opened` reads it as absent.
      if (choice === opened.face?.[part]) {
        continue;
      }

      if (choice === undefined) {
        face.delete(part);
      } else {
        face.set(part, choice);
      }
    }
  } else if (!isSameFace) {
    fields.set("face", fields.createNode(draft.face));
  }

  return Option.some(
    [
      isSameName && isSameFace
        ? content.slice(0, content.length - body.length)
        : `---\n${fields.toString({ lineWidth: 0 })}---\n`,
      opened.instructions === draft.instructions ? body : `\n${String.trim(draft.instructions)}\n`,
    ].join(""),
  );
};

/**
 * `content`, an agent's file, with the rule `to` for `tool`, or without the tool's line. The rest stays as in `edited`.
 * None when the rules aren't written as lines of their own, or the file isn't UTF-8.
 */
const withRule = (content: string, { tool, to }: Pick<RuleChange, "tool" | "to">) => {
  const [, header = "", body = ""] = frontMatter.exec(content) ?? [];
  const fields = parseDocument(header, { intAsBigInt: true });
  const rules = fields.get("rules", true);

  if (content.includes("\uFFFD") || (rules !== undefined && !isMap(rules))) {
    return Option.none();
  }

  if (to !== undefined) {
    fields.setIn(["rules", tool], to);
  } else if (rules?.items.length === 1 && rules.has(tool)) {
    fields.delete("rules");
  } else {
    rules?.delete(tool);
  }

  return Option.some(`---\n${fields.toString({ lineWidth: 0 })}---\n${body}`);
};

/**
 * What the reader reads in `workspace`: each `agents/<id>.md` whose name doesn't start with a dot and is an `AgentId`,
 * that is a plain file a version can hold and that parses, in order of name; and each file it skips, with the reason.
 * History asks the same question, so a version is judged by the files that were read.
 */
export const read = Effect.fnUntraced(function* (workspace: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(workspace, "agents");

  const names = yield* fileSystem.readDirectory(folder).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])),
    Effect.orDie,
  );

  // A version holds a linked folder as the link, never as the files it leads to.
  const isLink = yield* fileSystem.lstat(folder).pipe(
    Effect.map(({ type }) => type === "SymbolicLink"),
    Effect.orElseSucceed(() => false),
  );

  if (isLink) {
    return {
      agents: [],
      skipped: [
        {
          file: "agents",
          why: "it is a link, and must be a folder, so no agents are read",
          cause: undefined,
        },
      ],
    };
  }

  // The lock Emacs keeps beside a file you edit starts with `.#`, and comes and goes without a word.
  const files = Array.sort(
    Array.filter(names, (name) => name.endsWith(".md") && !name.startsWith(".#")),
    String.Order,
  );

  const ownTools = yield* ownToolNames(workspace);

  const [agents, skipped] = yield* Effect.partition(files, (name) =>
    Effect.gen(function* () {
      if (name.startsWith(".")) {
        return yield* new Skipped({ why: "its name starts with a dot" });
      }

      const id = yield* Effect.mapError(
        isAgentId(name.slice(0, -".md".length)),
        () => new Skipped({ why: idRule }),
      );

      const content = yield* readPlain(path.join(folder, name));

      return yield* parse(id, content, ownTools);
    }).pipe(
      Effect.map((parsed) => ({ ...parsed, file: `agents/${name}` })),
      Effect.mapError(({ why, cause }) => ({ file: `agents/${name}`, why, cause })),
    ),
  );

  return { agents, skipped };
});

/** What to know of a rule for a name none of goodbots' own tools has: the reader can't tell what a source gives. */
export const noTool =
  "goodbots has no tool of its own with this name, so it does nothing unless a tool from outside has it";

/**
 * Agents read from the workspace on every call, so an edit applies to the next turn. Without an
 * `agents/` folder there are none. They are also read once at start, so an unreadable folder stops goodbots there
 * instead of failing every page.
 * A file a version can't hold, that can't be read or that doesn't parse is skipped with a warning, and so is a whole
 * `agents/` that is a link, and a file whose name isn't an agent id. A rule for a name
 * that neither goodbots' tools nor yours have, a line goodbots doesn't know, and a part of a face it can't draw, are
 * warnings too, logged when those change.
 */
export const layer = (options: Options) =>
  Layer.effect(
    Agents.Service,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = path.join(options.folder, "agents");
      const logged = yield* Ref.make("");

      const readFolder = read(options.folder).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      );

      const ownTools = ownToolNames(options.folder).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      );

      // Without a word in the log, which has these from `readAll`.
      const broken = Effect.map(readFolder, ({ skipped }) =>
        Array.map(skipped, ({ file, why }) => ({ file, why })),
      );

      const readAll = Effect.gen(function* () {
        const { agents, skipped } = yield* readFolder;

        yield* Effect.forEach(skipped, ({ file, why, cause }) =>
          cause === undefined
            ? Effect.logWarning(`Skipping ${file}: ${why}`)
            : Effect.logWarning(`Skipping ${file}: ${why}`, cause),
        );

        const own = yield* ownTools;

        const lines = Array.join(
          Array.flatMap(agents, ({ agent, file, faults }) => [
            ...Array.filterMap(Record.keys(agent.rules ?? {}), (tool) =>
              // An agent's file can't tell which connections there are, so a line for one says nothing here.
              tool === defaultKey ||
              ThreadTools.allNames.has(tool) ||
              own.has(tool) ||
              Option.isSome(connectionKeyOf(tool))
                ? Result.failVoid
                : Result.succeed(`${file}, rules.${tool}: ${noTool}`),
            ),
            ...Array.map(faults, (fault) => `${file}, ${fault}`),
          ]),
          "\n",
        );

        if (lines !== (yield* Ref.getAndSet(logged, lines)) && lines !== "") {
          yield* Effect.logWarning(lines);
        }

        return agents;
      });

      const atStart = yield* readAll;
      const names = Array.map(atStart, ({ agent }) => agent.name);

      yield* Effect.logInfo(
        `Workspace ${options.folder}, agents: ${Array.join(names, ", ") || "none"}`,
      );

      /** An agent and its file's text, whatever else is in the folder. */
      const openFile = Effect.fnUntraced(function* (agentId: AgentId) {
        const file = `${agentId}.md`;

        const own = yield* ownTools;

        return yield* readPlain(path.join(folder, file)).pipe(
          Effect.flatMap((content) =>
            Effect.map(parse(agentId, content, own), ({ agent, instructions }) => ({
              agent,
              instructions,
              content,
            })),
          ),
          Effect.mapError(() => new AgentNotFound({ agentId })),
        );
      });

      /**
       * Puts `change`'s text in place of the agent's file, while the file still holds what `digest` names. Refused
       * unless it reads as the agent `wanted`.
       */
      const rewrite = Effect.fnUntraced(function* (
        agentId: AgentId,
        digest: string,
        change: () => Option.Option<string>,
        wanted: Agent,
      ) {
        const file = path.join(folder, `${agentId}.md`);
        const own = yield* ownTools;

        const next = yield* Effect.try(change).pipe(
          Effect.flatMap(Effect.fromOption),
          Effect.tap((next) =>
            Effect.filterOrFail(
              parse(agentId, next, own),
              (read) => Equal.equals(read.agent, wanted) && Buffer.byteLength(next) <= maxBytes,
            ),
          ),
          Effect.mapError(
            () =>
              new SaveRefused({
                reason: `goodbots can't write this into agents/${agentId}.md without losing part of it. Edit the file yourself.`,
              }),
          ),
        );

        // Written whole beside the workspace's files, then moved into place in one step.
        const temporary = yield* Effect.orDie(
          fileSystem.makeTempDirectoryScoped({ directory: options.folder, prefix: ".goodbots-" }),
        );

        const written = path.join(temporary, "agent.md");

        yield* Effect.orDie(
          Effect.gen(function* () {
            yield* fileSystem.writeFileString(written, next);
            yield* fileSystem.chmod(written, (yield* fileSystem.stat(file)).mode & 0o777);
          }),
        );

        if (digestOf((yield* openFile(agentId)).content) !== digest) {
          return yield* new AgentChanged({ agentId });
        }

        yield* Effect.orDie(fileSystem.rename(written, file));
      }, Effect.scoped);

      return Agents.Service.of({
        list: Effect.map(
          readAll,
          Array.map(({ agent }) => agent),
        ).pipe(Effect.withSpan("Agents.list")),
        broken,
        // Read again and again, as an edit by hand tells goodbots nothing. A read that fails changes nothing: pages
        // follow this for more than files, and the next read of the agents says why.
        followBroken: Stream.fromEffectSchedule(
          Effect.catchDefect(Effect.asSome(broken), () => Effect.succeedNone),
          Schedule.spaced("2 seconds"),
        ).pipe(
          Stream.mapAccum(Array.empty<Agents.Broken>, (last, read) => {
            const now = Option.getOrElse(read, () => last);

            return [now, [now]];
          }),
          Stream.changes,
        ),
        get: (agentId) =>
          Effect.flatMap(readAll, (all) =>
            Effect.mapError(
              Effect.fromOption(Array.findFirst(all, ({ agent }) => agent.id === agentId)),
              () => new AgentNotFound({ agentId }),
            ),
          ).pipe(Effect.withSpan("Agents.get")),
        create: Effect.fn("Agents.create")(function* (agentId, draft) {
          yield* Effect.orDie(fileSystem.makeDirectory(folder, { recursive: true }));

          const file = path.join(folder, `${agentId}.md`);

          // `wx` fails on any file of this name, one goodbots can't read included.
          yield* fileSystem.writeFileString(file, written(draft), { flag: "wx" }).pipe(
            Effect.catchReason("PlatformError", "AlreadyExists", () =>
              Effect.fail(new AgentIdTaken({ agentId })),
            ),
            // A write cut short, by a full disk, leaves half an agent behind.
            Effect.catchTag("PlatformError", (error) =>
              Effect.andThen(Effect.ignore(fileSystem.remove(file)), Effect.die(error)),
            ),
          );
        }),
        open: Effect.fn("Agents.open")(function* (agentId) {
          const { content, ...opened } = yield* openFile(agentId);

          return { ...opened, digest: digestOf(content) };
        }),
        edit: Effect.fn("Agents.edit")(function* (agentId, draft, digest) {
          const { content, agent, instructions } = yield* openFile(agentId);

          yield* rewrite(
            agentId,
            digest,
            () => edited(content, { ...agent, instructions }, draft),
            {
              ...Struct.omit(agent, ["face"]),
              ...Struct.omit(draft, ["instructions"]),
            },
          );
        }),
        setRule: Effect.fn("Agents.setRule")(function* (agentId, change, digest) {
          const { content, agent } = yield* openFile(agentId);
          const { tool, to } = change;

          const others = Record.remove(agent.rules ?? {}, tool);
          const rules = to === undefined ? others : { ...others, [tool]: to };

          yield* rewrite(agentId, digest, () => withRule(content, change), {
            ...Struct.omit(agent, ["rules"]),
            ...(!Record.isEmptyRecord(rules) && { rules }),
          });
        }),
      });
    }),
  );

export * as WorkspaceAgents from "./agents.ts";
