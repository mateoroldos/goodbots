/**
 * Runs in a process of its own, one for each request, in the workspace's `tools/`. It is written there with `tool.ts`,
 * so it imports only what is written beside it.
 */
import { existsSync, readFileSync, realpathSync, writeSync } from "node:fs";
import { relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { Asked, Described, Ended, NoTool, Reply } from "./messages.ts";
import type { DescribedSchema, ObjectSchema } from "./tool.ts";
import { mark, z } from "./tool.ts";

/** Why a file gives no tool. */
class NotATool extends Error {
  readonly reply: NoTool;

  constructor(reply: NoTool) {
    super(reply._tag);
    this.reply = reply;
  }
}

const refused = (why: string, fix: string) => new NotATool({ _tag: "Refused", why, fix });

/** Written before it returns, so what a tool does next, such as ending the process, can't lose it. */
const say = (reply: Reply) => {
  const line = Buffer.from(`${JSON.stringify(reply)}\n`);

  for (let sent = 0; sent < line.length;) {
    try {
      sent += writeSync(3, line, sent);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EAGAIN")) {
        throw error;
      }

      // goodbots hasn't read the last part yet.
      Bun.sleepSync(1);
    }
  }
};

/** What was thrown, in words: a tool can throw anything. */
const messageOf = (error: unknown) => {
  const message = error instanceof Error ? error.message || error.name : error;

  return typeof message === "string" && message !== "" ? message : Bun.inspect(message);
};

/** A file's own words, as a sentence of goodbots' repeats them: between backticks there is what goodbots says to run. */
const repeated = (text: string) => text.replaceAll("`", "'");

const has = <K extends PropertyKey>(
  value: unknown,
  key: K,
): value is { readonly [P in K]: unknown } =>
  (typeof value === "object" || typeof value === "function") && value !== null && key in value;

/**
 * `stripe` for `stripe/webhooks`, `@acme/api` for `@acme/api/v2`, and nothing for a file's path or what no package is
 * called: it ends in a command you run.
 */
const packageOf = (specifier: string) =>
  /^(?:@[\w~-][\w.~-]*\/)?\w[\w.~-]*(?=\/|$)/.exec(specifier)?.[0];

/** `file` as a person finds it from `tools/`. */
const within = (file: string) => repeated(relative(process.cwd(), realpathSync(file)));

/** `text` with the files of `tools/` it names as a person finds them there. */
const fromHere = (text: string) => repeated(text.replaceAll(`${process.cwd()}/`, ""));

const Manifest = z.object({
  dependencies: z.record(z.string(), z.string()).default({}),
  devDependencies: z.record(z.string(), z.string()).default({}),
});

/** Whether the folder's `package.json` names the package `name`. */
const isListed = (name: string) => {
  try {
    const manifest = Manifest.parse(JSON.parse(readFileSync("package.json", "utf8")));

    return name in { ...manifest.dependencies, ...manifest.devDependencies };
  } catch {
    return false;
  }
};

/** Where in your own files `error` was thrown, as its stack has it: ", in send-invoice.ts at line 3". */
const placeOf = (error: unknown) => {
  const frames = (error instanceof Error && error.stack) || "";

  const own = [...frames.matchAll(/^ +at (?:.* \()?(\/.+?):(\d+)/gm)].find(
    ([, file = ""]) =>
      file.startsWith(`${process.cwd()}/`) && !file.includes("/node_modules/") && existsSync(file),
  );

  return own?.[1] === undefined ? "" : `, in ${within(own[1])} at line ${own[2]}`;
};

/** What went wrong as a file loaded. */
const loadFailure = (failure: unknown) => {
  // Bun gathers a file's syntax errors, when it has more than one.
  const error: unknown = failure instanceof AggregateError ? failure.errors[0] : failure;

  if (error instanceof ResolveMessage && error.code === "ERR_MODULE_NOT_FOUND") {
    // Installing a package of a name that is almost goodbots' would run a stranger's code.
    if (/^@?goo?d-?bo?[ts]{0,2}([/-]|$)/i.test(error.specifier)) {
      return refused(
        `Nothing is at \`${repeated(error.specifier)}\`, which ${within(error.referrer)} imports.`,
        "Import `tool` and `z` from `goodbots/tool`.",
      );
    }

    const name = packageOf(error.specifier);

    // An installed package can lack the part a file imports, and `lib/part` can be meant for the folder beside it.
    return name === undefined || existsSync(`node_modules/${name}`) || existsSync(name)
      ? refused(
          `Nothing is at \`${repeated(error.specifier)}\`, which ${within(error.referrer)} imports.`,
          "Correct the import. One of a file of yours starts with `./` or `../`.",
        )
      : new NotATool({ _tag: "MissingPackage", name, isListed: isListed(name) });
  }

  if (error instanceof BuildMessage) {
    // Without a place, it couldn't read the file: its message says which.
    return error.position === null
      ? refused(`${fromHere(error.message)}.`, "Let the user goodbots runs as read that file.")
      : refused(
          `${repeated(error.message)}, in ${within(error.position.file)} at line ${error.position.line}.`,
          "Fix it and save the file.",
        );
  }

  // An import of what the other file doesn't export.
  if (error instanceof SyntaxError) {
    return refused(fromHere(error.message), "Correct the import, or export that name.");
  }

  return refused(
    `It stopped while loading${placeOf(error)}: ${repeated(messageOf(error))}`,
    "Fix it and save the file. If it needs a secret or does work, move that into `execute`, which alone gets secrets.",
  );
};

const isDescribed = (schema: unknown): schema is DescribedSchema =>
  has(schema, "~standard") && has(schema["~standard"], "jsonSchema");

const isPlain = (schema: unknown): schema is ObjectSchema =>
  has(schema, "type") && schema.type === "object" && !has(schema, "~standard");

const useAnObject = "Use `z.object({ … })`, with `z` from goodbots/tool.";

/** What `tool` was given, checked: a file can be JavaScript, or run before its types are right. */
const Definition = z.strictObject({
  description: z.string().trim().min(1),
  input: z
    .union([z.custom<DescribedSchema>(isDescribed), z.custom<ObjectSchema>(isPlain)])
    .default({ type: "object", properties: {} }),
  readOnly: z.boolean().default(false),
  secrets: z.array(z.string().regex(/^[A-Za-z_]\w*$/)).default([]),
  execute: z.custom<(input: unknown, context: unknown) => unknown>(
    (execute) => typeof execute === "function",
  ),
});

/** Why a part of a definition can't be used, and how to fix it. */
const wrong: Record<keyof z.output<typeof Definition>, readonly [why: string, fix: string]> = {
  description: [
    "It has no `description`.",
    "Say what the tool does and when to use it: an agent chooses it by that.",
  ],
  input: [
    "Its `input` isn't a schema of an object that can say itself as JSON Schema.",
    useAnObject,
  ],
  readOnly: [
    "Its `readOnly` isn't true or false.",
    "Write `readOnly: true` if it changes nothing.",
  ],
  secrets: [
    "Its `secrets` aren't a list of names.",
    'List names, never values, as in `secrets: ["STRIPE_KEY"]`.',
  ],
  execute: ["It has no `execute`.", "Add the function that runs a call."],
};

/** The tool `file` exports. */
const load = async (file: string) => {
  const exported: unknown = await import(pathToFileURL(file).href).catch((error: unknown) => {
    throw loadFailure(error);
  });

  if (!has(exported, "default") || !has(exported.default, mark)) {
    throw refused(
      "It has no `export default tool({ … })`.",
      "Add one, or move the file to tools/lib/ if it is a part other tools share.",
    );
  }

  const tool = exported.default;

  const second = Object.entries<unknown>(exported).find(
    ([, value]) => value !== tool && has(value, mark),
  );

  if (second !== undefined) {
    throw refused(
      `It exports a second tool, \`${repeated(second[0])}\`.`,
      "Give each tool a file of its own.",
    );
  }

  const definition = Definition.safeParse(tool);

  if (!definition.success) {
    const { issues } = definition.error;

    // Said first: a misspelt name is also why another field is missing.
    const [unknown] = issues.flatMap((issue) =>
      issue.code === "unrecognized_keys" ? issue.keys : [],
    );

    throw unknown === undefined
      ? refused(...wrong[Definition.keyof().parse(issues[0]?.path[0])])
      : refused(
          `A tool has no \`${repeated(unknown)}\`.`,
          `Remove it or correct its name: a tool has ${Definition.keyof().options.join(", ")}.`,
        );
  }

  return definition.data;
};

/** What lets an object's schema hold fields that its `properties` don't name. */
const opening = [
  "additionalProperties",
  "patternProperties",
  "unevaluatedProperties",
  "$ref",
  "allOf",
  "anyOf",
  "oneOf",
  "if",
];

/** `schema`, saying that there are no other fields unless it speaks of them itself. */
const closed = (schema: ObjectSchema): ObjectSchema =>
  opening.some((keyword) => keyword in schema)
    ? schema
    : { ...schema, additionalProperties: false };

const keysOf = (value: unknown) =>
  typeof value === "object" && value !== null ? Object.keys(value) : [];

/** Why `given` has a field that `parameters` doesn't: a schema can drop one without a word, such as a misspelt `dryRun`. */
const unknownFields = (parameters: ObjectSchema, given: unknown) => {
  if (parameters.additionalProperties !== false || "patternProperties" in parameters) {
    return undefined;
  }

  const known = keysOf(parameters.properties);
  const unknown = keysOf(given).filter((name) => !known.includes(name));

  if (unknown.length === 0) {
    return undefined;
  }

  return `It has no field ${unknown.join(", ")}. ${known.length === 0 ? "It takes nothing." : `Its fields: ${known.join(", ")}.`}`;
};

/** `input` as an agent is told it. */
const parametersOf = (input: DescribedSchema | ObjectSchema): ObjectSchema => {
  try {
    if (isDescribed(input)) {
      return closed(
        z
          .looseObject({ type: z.literal("object") })
          .parse(input["~standard"].jsonSchema.input({ target: "draft-2020-12" })),
      );
    }

    // Calls are checked with it, so a schema that can't check one is refused here.
    z.fromJSONSchema(input);

    return closed(input);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw refused("Its `input` isn't an object.", useAnObject);
    }

    throw refused(
      `Its \`input\` can't be told to an agent: ${repeated(messageOf(error))}.`,
      isDescribed(input)
        ? "Use only what JSON holds. A date is text: `z.iso.date()`, or `z.iso.datetime()` with its time."
        : useAnObject,
    );
  }
};

const describe = async (file: string): Promise<Described> => {
  const { description, input, readOnly, secrets } = await load(file);

  return { _tag: "Described", description, parameters: parametersOf(input), readOnly, secrets };
};

/** The most characters of an answer that are passed on. */
const longest = 1_000_000;

/** What Standard Schema says of a value. */
const Verdict = z.union([
  z.object({
    issues: z.array(
      z.object({
        message: z.string(),
        path: z.array(z.union([z.string(), z.number(), z.object({ key: z.unknown() })])).optional(),
      }),
    ),
  }),
  z.object({ value: z.unknown() }),
]);

/** A value a tool returned that would lose what it holds as JSON, or never end. */
class Unholdable extends Error {}

/** Refuses what JSON would turn into `{}` without a word: a response, a file, a map, a generator, an error. */
const holdable = (value: unknown) => {
  if (
    !Array.isArray(value) &&
    typeof value === "object" &&
    (value instanceof Blob ||
      value instanceof Response ||
      value instanceof Request ||
      value instanceof Promise ||
      value instanceof Error ||
      value instanceof ArrayBuffer ||
      has(value, Symbol.iterator) ||
      has(value, Symbol.asyncIterator))
  ) {
    // `[object Response]`: a generator has no constructor to name.
    const name = Object.prototype.toString.call(value).slice("[object ".length, -1);

    throw new Unholdable(`a ${name}, which isn't text or JSON`);
  }

  return value;
};

/** `value` as the text an agent reads. */
const textOf = (value: unknown) => {
  if (value === undefined) {
    return "Done.";
  }

  if (typeof value === "string") {
    return value;
  }

  const text = JSON.stringify(value, function (this: Readonly<Record<string, unknown>>, key, now) {
    // A Buffer has already told its bytes as numbers here.
    return holdable(ArrayBuffer.isView(this[key]) ? this[key] : now);
  });

  if (text === undefined) {
    throw new Unholdable(`a ${typeof value}, which isn't text or JSON`);
  }

  return text;
};

const answer = (value: unknown): Ended => {
  try {
    const text = textOf(value);

    return { _tag: "Answered", text: text.slice(0, longest), length: text.length };
  } catch (error) {
    return {
      _tag: "Unanswerable",
      why: error instanceof Unholdable ? error.message : "what JSON can't hold",
    };
  }
};

const call = async ({
  file,
  input: given,
  secrets,
}: Extract<Asked, { _tag: "Call" }>): Promise<Ended> => {
  const { input, execute } = await load(file);
  const unknown = unknownFields(parametersOf(input), given);

  if (unknown !== undefined) {
    return { _tag: "InputRefused", issues: unknown };
  }

  const stop = new AbortController();

  // goodbots asks once, and kills the process a moment later.
  process.on("SIGTERM", () => stop.abort());

  try {
    const schema = isDescribed(input) ? input : z.fromJSONSchema(input);
    const verdict = Verdict.parse(await schema["~standard"].validate(given));

    if ("issues" in verdict) {
      const issues = verdict.issues.map(({ message, path = [] }) =>
        [path.map((part) => String(has(part, "key") ? part.key : part)).join("."), message]
          .filter((part) => part !== "")
          .join(": "),
      );

      return { _tag: "InputRefused", issues: issues.join("; ") };
    }

    say({ _tag: "Started" });

    return answer(await execute(verdict.value, { secrets, signal: stop.signal }));
  } catch (error) {
    // oxlint-disable-next-line no-console -- For whoever wrote the tool, with the line it happened at.
    console.error(error);

    const message = messageOf(error);

    return { _tag: "Threw", message: message.slice(0, longest), length: message.length };
  }
};

const goodbots = process.ppid;

// goodbots was killed, or its terminal closed: nothing else would end this process and what it started.
setInterval(() => {
  if (process.ppid !== goodbots) {
    process.kill(-process.pid, "SIGKILL");
  }
}, 1000);

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: goodbots wrote it, as an `Asked`.
const request = (await Bun.stdin.json()) as Asked;

const reply = async () => {
  try {
    return request._tag === "Call" ? await call(request) : await describe(request.file);
  } catch (error) {
    if (error instanceof NotATool) {
      return error.reply;
    }

    throw error;
  }
};

say(await reply());

// What the file left running, such as a timer or a connection, would keep the process.
process.exit(0);
