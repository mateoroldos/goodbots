import { OutsideText } from "@goodbots/core/outside-text";
import { SecretText } from "@goodbots/core/secret-text";
import type { ToolSource } from "@goodbots/core/tool-source";
import type { ConnectionId, WebReach } from "@goodbots/domain/connection";
import { Disconnected } from "@goodbots/domain/connection";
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

/** The most characters kept of anything a server says. */
const mostText = 1_000_000;

/** The most characters kept of what a tool or one of its inputs is for: every step sends it. */
const mostDescribed = 4000;

const reasonIn = ({ reason }: McpClientError.McpClientError) =>
  Predicate.isTagged(reason, "TransportError")
    ? ConnectionHttp.reasonIn(reason.cause)
    : Option.none();

/** What a server that answered `status` is telling, when it says who may use it. */
const refusedBy = ({ signsIn }: WebReach, status: number) =>
  status === 401 || status === 403
    ? Option.some(
        Predicate.isTagged(signsIn, "Token")
          ? Disconnected.cases.NeedsSecret.make({ name: signsIn.name, why: "refused" })
          : Disconnected.cases.NeedsSignIn.make({}),
      )
    : Option.none();

/** Why `error` kept goodbots from starting with the server, or reading its tools. */
const reasonOf = (reach: WebReach, error: McpClientError.McpClientError): Disconnected =>
  Option.getOrElse(reasonIn(error), () =>
    Match.value(error.reason).pipe(
      Match.tag("HttpError", ({ status }) =>
        Option.getOrElse(refusedBy(reach, status), () =>
          Disconnected.cases.BadAnswer.make({ status }),
        ),
      ),
      Match.tag("TransportError", "TimeoutError", "ClosedError", () =>
        Disconnected.cases.NoAnswer.make({}),
      ),
      Match.orElse(() => Disconnected.cases.BadAnswer.make({})),
    ),
  );

/** Whether another version of the protocol may do better. */
const isAboutVersion = ({ reason }: McpClientError.McpClientError) =>
  Match.value(reason).pipe(
    Match.tag("UnsupportedError", "ProtocolError", () => true),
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

/** A tool as goodbots offers it, with the server's own description of it, which a call needs. */
export interface Offered extends ToolSource.Tool {
  readonly original: McpSchema.Tool;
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
}

/**
 * The server of the connection `id` at `reach`, until the caller's scope closes. It speaks the first version the server
 * takes, given `secrets`, those its line names.
 */
export const connect = Effect.fn("Client.connect")(function* (
  id: ConnectionId,
  reach: WebReach,
  secrets: SecretText.Secrets,
) {
  const { transport } = yield* ConnectionHttp.make(reach, secrets);
  const failing = (error: McpClientError.McpClientError) => reasonOf(reach, error);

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
        timeout: toAnswer,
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
  ).pipe(Effect.mapError(failing));

  const list = Effect.sync(() => unreadable.clear()).pipe(
    Effect.andThen(client.listTools()),
    Effect.mapError(failing),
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

  const server: Server = { list };

  return server;
});

export * as Client from "./client.ts";
