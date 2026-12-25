/**
 * Runs in a process of its own, one for each request, in the workspace's `tools/`. It is written there with `tool.ts`,
 * so it imports only what is written beside it.
 */
import { writeSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { Asked, Described, Reply } from "./messages.ts";
import type { DescribedSchema, ObjectSchema } from "./tool.ts";
import { z } from "./tool.ts";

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

const has = <K extends PropertyKey>(
  value: unknown,
  key: K,
): value is { readonly [P in K]: unknown } =>
  (typeof value === "object" || typeof value === "function") && value !== null && key in value;

const isDescribed = (schema: unknown): schema is DescribedSchema =>
  has(schema, "~standard") && has(schema["~standard"], "jsonSchema");

const isPlain = (schema: unknown): schema is ObjectSchema =>
  has(schema, "type") && schema.type === "object" && !has(schema, "~standard");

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

/** The tool `file` exports. */
const load = async (file: string) => {
  const exported: unknown = await import(pathToFileURL(file).href);

  return Definition.parse(has(exported, "default") ? exported.default : undefined);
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

/** `input` as an agent is told it. */
const parametersOf = (input: DescribedSchema | ObjectSchema): ObjectSchema =>
  closed(
    isDescribed(input)
      ? z
          .looseObject({ type: z.literal("object") })
          .parse(input["~standard"].jsonSchema.input({ target: "draft-2020-12" }))
      : input,
  );

const describe = async (file: string): Promise<Described> => {
  const { description, input, readOnly, secrets } = await load(file);

  return { _tag: "Described", description, parameters: parametersOf(input), readOnly, secrets };
};

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: goodbots wrote it, as an `Asked`.
const request = (await Bun.stdin.json()) as Asked;

say(await describe(request.file));

// What the file left running, such as a timer or a connection, would keep the process.
process.exit(0);
