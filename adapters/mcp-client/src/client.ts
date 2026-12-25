import { OutsideText } from "@goodbots/core/outside-text";
import { SecretText } from "@goodbots/core/secret-text";
import { ToolSource } from "@goodbots/core/tool-source";
import type { ConnectionId, Reach } from "@goodbots/domain/connection";
import { problemOf, Disconnected } from "@goodbots/domain/connection";
import type { ToolCallPart } from "@goodbots/domain/message";
import { sentenceOf } from "@goodbots/domain/tool-problem";
import {
  Array,
  Effect,
  Exit,
  Match,
  Option,
  Order,
  Predicate,
  Result,
  Schema,
  Scope,
  String,
} from "effect";
import type { JsonSchema } from "effect";
import type { McpClientError } from "effect/ai";
import { McpClient, McpProtocol, McpSchema } from "effect/ai";
import { ConnectionHttp } from "./connection-http.ts";
import { ConnectionProgram } from "./connection-program.ts";
import { toolName } from "./tool-name.ts";

/** The protocol's versions in the order to try them: what most servers speak, then older, then the one without sessions. */
const versions = [
  McpProtocol.v2025_11_25,
  McpProtocol.v2025_06_18,
  McpProtocol.v2026_07_28,
  McpProtocol.v2025_03_26,
] as const;

/** How long a server has to answer anything but a call. Some take 15 seconds to list their tools. */
const toAnswer = "30 seconds";

/** How long a program has to start: `bunx` and `npx` download it the first time. */
const toStart = "5 minutes";

/** How long one call may take. */
const toRun = "2 minutes";

/** The most characters kept of anything a server says. */
const mostText = 1_000_000;

/** The most characters kept of what a tool or one of its inputs is for: every step sends it. */
const mostDescribed = 4000;

const isParams = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

const reasonIn = ({ reason }: McpClientError.McpClientError) =>
  Predicate.isTagged(reason, "TransportError")
    ? ConnectionHttp.reasonIn(reason.cause)
    : Option.none();

/** What a server that answered `status` is telling, when it says who may use it. */
const refusedBy = (reach: Reach, status: number) =>
  status === 401 || status === 403
    ? Option.some(
        Predicate.isTagged(reach, "Web") && Predicate.isTagged(reach.signsIn, "Token")
          ? Disconnected.cases.NeedsSecret.make({ name: reach.signsIn.name, why: "refused" })
          : Disconnected.cases.NeedsSignIn.make({ why: "never" }),
      )
    : Option.none();

/** Fails with why an error kept goodbots from starting with the server, or reading its tools. */
const reasonOf =
  (reach: Reach, whyGone: Effect.Effect<Disconnected>) => (error: McpClientError.McpClientError) =>
    Effect.flip(
      Option.match(reasonIn(error), {
        onSome: Effect.succeed,
        onNone: () =>
          Match.value(error.reason).pipe(
            Match.tag("HttpError", ({ status }) =>
              Effect.succeed(
                Option.getOrElse(refusedBy(reach, status), () =>
                  Disconnected.cases.BadAnswer.make({ status }),
                ),
              ),
            ),
            Match.tag("TimeoutError", () => Effect.succeed(Disconnected.cases.NoAnswer.make({}))),
            Match.tag("TransportError", "ClosedError", () => whyGone),
            Match.orElse(() => Effect.succeed(Disconnected.cases.BadAnswer.make({}))),
          ),
      }),
    );

/** Whether another version of the protocol may do better. */
const isAboutVersion = ({ reason }: McpClientError.McpClientError) =>
  Match.value(reason).pipe(
    Match.tag("UnsupportedError", () => true),
    // Without a code it isn't the server's answer but something goodbots couldn't read.
    Match.tag("ProtocolError", ({ code }) => code !== undefined),
    Match.tag("HttpError", ({ status }) => [400, 404, 405].includes(status)),
    Match.orElse(() => false),
  );

const decodeList = Schema.decodeUnknownOption(
  Schema.StructWithRest(Schema.Struct({ tools: Schema.Array(Schema.Json) }), [
    Schema.Record(Schema.String, Schema.Json),
  ]),
);

const isTool = Schema.is(Schema.toEncoded(McpSchema.Tool));
const nameIn = Schema.decodeUnknownOption(Schema.Struct({ name: Schema.String }));

/** `transport`, telling `leave` of each listed tool Effect can't read, which would have it refuse the whole list. */
const forgiving = (
  transport: McpClient.Transport,
  leave: (name: string) => void,
): McpClient.Transport => ({
  ...transport,
  request: (message, tool) =>
    Effect.map(transport.request(message, tool), (response) => {
      if (message.method !== "tools/list" || response.error !== undefined) {
        return response;
      }

      const list = decodeList(response.result);

      if (Option.isNone(list)) {
        return response;
      }

      const [tools, odd] = Array.partition(list.value.tools, (tool) =>
        isTool(tool) ? Result.succeed(tool) : Result.fail(tool),
      );

      for (const tool of odd) {
        leave(
          Option.match(nameIn(tool), {
            onNone: () => "without a name",
            onSome: ({ name }) => name,
          }),
        );
      }

      return { ...response, result: { ...list.value, tools } };
    }),
});

const decodeSchema = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));

/** `schema` with each description as `describe` gives it. The rest stays, as a call has to match it. */
const cleanSchema = (schema: JsonSchema.JsonSchema, describe: (text: string) => string) =>
  decodeSchema(
    JSON.parse(
      JSON.stringify(schema, (key, value: Schema.Json) =>
        key === "description" && String.isString(value) ? describe(value) : value,
      ),
    ),
  );

/** What a result says, as text. */
const textOf = ({ content, structuredContent }: McpSchema.CallToolResult) => {
  const parts = Array.map(content, (part) => {
    switch (part.type) {
      case "text":
        return part.text;
      case "resource_link":
        return `${part.name}: ${part.uri}`;
      case "resource":
        return "text" in part.resource
          ? part.resource.text
          : `[A file, left out: ${part.resource.uri}]`;
      case "image":
        return "[An image, left out]";
      case "audio":
        return "[A sound, left out]";
    }
  });

  return parts.length === 0 && structuredContent !== undefined
    ? JSON.stringify(structuredContent)
    : Array.join(parts, "\n");
};

/** The server forgot goodbots before it ran the call: a new client may send it again. */
export class SessionEnded extends Schema.TaggedError<SessionEnded>()("Client.SessionEnded", {}) {}

const failed = (note: string, message = "") => new ToolSource.ToolFailed({ message, note });

const unknown = (note: string, message = "") => new ToolSource.OutcomeUnknown({ message, note });

/** Whether `problemOf` repeats what a service or program said. */
const quotes = Disconnected.isAnyOf(["Blocked", "Moved", "Stopped"]);

/** What a call answers when `trouble`, of the connection `id`, kept it from running. */
export const didNotRun = (id: ConnectionId, trouble: Disconnected, secretsFolder: string) => {
  const why = sentenceOf(problemOf(id, trouble, secretsFolder));

  return quotes(trouble)
    ? failed(`${id} didn't run it.`, why)
    : failed(`${id} didn't run it. ${why}`);
};

/** A tool as goodbots offers it, with the server's own description of it, which a call needs. */
export interface Offered extends ToolSource.Tool {
  readonly original: McpSchema.Tool;
}

/** Where things are, as absolute paths. */
export interface Folders {
  /** Where a program runs. */
  readonly workspace: string;
  /** Where a problem says to save a secret. Its value comes from the config. */
  readonly secrets: string;
}

/** What a server lists. */
export interface Listed {
  /** By name, as it may list them in any order. */
  readonly tools: ReadonlyArray<Offered>;
  /** The names of those goodbots can't read. */
  readonly unreadable: ReadonlyArray<string>;
}

/** A server goodbots is connected to. */
export interface Server {
  /** Its tools now. */
  readonly list: Effect.Effect<Listed, Disconnected>;
  /**
   * Runs a tool `list` gave. It fails as `ToolFailed` only when the server said so, or can't have run it: any other
   * end may have come after it did.
   */
  readonly call: (
    tool: Offered,
    params: ToolCallPart["params"],
  ) => Effect.Effect<string, ToolSource.ToolFailed | ToolSource.OutcomeUnknown | SessionEnded>;
  /** Fails once there is no server to ask any more, as when a program ends. */
  readonly gone: Effect.Effect<never, Disconnected>;
}

/**
 * The server of the connection `id` at `reach`, until the caller's scope closes. It speaks the first version the server
 * takes, given `secrets`, those its line names.
 */
export const connect = Effect.fn("Client.connect")(function* (
  id: ConnectionId,
  reach: Reach,
  secrets: SecretText.Secrets,
  folders: Folders,
) {
  const { transport, whyGone, gone } = Predicate.isTagged(reach, "Web")
    ? yield* ConnectionHttp.make(reach, secrets)
    : yield* ConnectionProgram.make(reach, secrets, folders.workspace);

  const failing = reasonOf(reach, whyGone);

  /** What the server says, cut, and without the secrets it was given. */
  const clean = (text: string, most = mostText) => {
    const isCut = text.length > most;
    const kept = SecretText.hidden(text.slice(0, most), secrets, { isCut });

    return isCut ? `${kept}\n[Cut here: the whole is ${text.length} characters.]` : kept;
  };

  const describe = (text: string) => OutsideText.withoutTokens(clean(text, mostDescribed));

  const scope = yield* Effect.scope;

  const unreadable = new Set<string>();

  const speaking = (protocol: (typeof versions)[number]) =>
    Effect.gen(function* () {
      // Its own, so a version the server refuses leaves no session behind.
      const own = yield* Scope.fork(scope);

      return yield* McpClient.make({
        name: "goodbots",
        version: "0.0.0",
        timeout: Predicate.isTagged(reach, "Web") ? toAnswer : toStart,
      }).pipe(
        Effect.provideServiceEffect(
          McpClient.Transport,
          Effect.map(transport(protocol), (transport) =>
            forgiving(transport, (name) => unreadable.add(name)),
          ),
        ),
        Scope.provide(own),
        Effect.tapCause((cause) => Scope.close(own, Exit.failCause(cause))),
      );
    });

  const [first, ...others] = versions;

  const client = yield* Array.reduce(others, speaking(first), (tried, protocol) =>
    Effect.catchIf(tried, isAboutVersion, (error) =>
      // The first refusal says most: a server that is no MCP server refuses them all.
      Effect.mapError(speaking(protocol), (next) => (isAboutVersion(next) ? error : next)),
    ),
  ).pipe(Effect.catch(failing));

  const list = Effect.sync(() => unreadable.clear()).pipe(
    Effect.andThen(client.listTools({ timeout: toAnswer })),
    Effect.catch(failing),
    Effect.map((tools) => {
      const offered = Array.map(tools, (original): Offered => ({
        name: toolName(id, original.name),
        description: describe(original.description ?? original.title ?? ""),
        parameters: cleanSchema(original.inputSchema, describe),
        readOnly: original.annotations?.readOnlyHint ?? false,
        from: id,
        original,
      }));

      return {
        tools: Array.sortWith(offered, ({ name }) => name, Order.String),
        unreadable: Array.map([...unreadable], (name) =>
          OutsideText.repeated(clean(name)).slice(0, 100),
        ),
      };
    }),
    Effect.withSpan("Client.list"),
  );

  const call = Effect.fn("Client.call")(function* (
    { original: tool }: Offered,
    params: ToolCallPart["params"],
  ) {
    const unreadable = unknown(`${id} answered in a way goodbots can't read.`);

    if (!isParams(params)) {
      return yield* failed("Its input must be an object.");
    }

    const result = yield* client.callTool({ tool, arguments: params }, { timeout: toRun }).pipe(
      Effect.mapError((error) =>
        Option.match(reasonIn(error), {
          onSome: (trouble) =>
            // Some servers run a call and then answer it with a redirect.
            Match.value(trouble).pipe(
              Match.tag("Moved", () =>
                unknown(
                  `${id} sent goodbots to another address.`,
                  problemOf(id, trouble, folders.secrets).why,
                ),
              ),
              Match.tag("BadAnswer", () => unknown(problemOf(id, trouble, folders.secrets).why)),
              Match.orElse(() => didNotRun(id, trouble, folders.secrets)),
            ),
          onNone: () =>
            Match.value(error.reason).pipe(
              Match.tag("InputRequiredError", () =>
                failed(
                  `${id} asked for something only a person can answer, which goodbots can't pass on yet.`,
                ),
              ),
              Match.tag("ProtocolError", ({ code, description }) =>
                code === undefined
                  ? unreadable
                  : failed(`${id} refused it.`, clean(description ?? "")),
              ),
              Match.tag("HttpError", ({ status, description }) =>
                // As after a redirect, only a refusal says that it didn't run.
                status < 400 || status === 408 || status >= 500
                  ? unknown(`${id} answered ${status}.`)
                  : Option.match(refusedBy(reach, status), {
                      onNone: () => failed(`${id} answered ${status}.`, clean(description ?? "")),
                      onSome: (trouble) => didNotRun(id, trouble, folders.secrets),
                    }),
              ),
              Match.tag("ClosedError", ({ sessionExpired }) =>
                sessionExpired === true
                  ? new SessionEnded()
                  : unknown(`The connection to ${id} closed before it answered.`),
              ),
              Match.tag("TimeoutError", () => unknown(`${id} took over ${toRun} to answer.`)),
              Match.tag("TransportError", () =>
                unknown(`The connection to ${id} broke before it answered.`),
              ),
              Match.orElse(() => unreadable),
            ),
        }),
      ),
    );

    const text = clean(textOf(result));

    return result.isError === true ? yield* new ToolSource.ToolFailed({ message: text }) : text;
  });

  const server: Server = { list, call, gone };

  return server;
});

export * as Client from "./client.ts";
