import {
  Address,
  ClientId,
  ConnectionId,
  namesSecret,
  LineSecretName,
  SignsIn,
  Reach,
} from "@goodbots/domain/connection";
import type { Connection } from "@goodbots/domain/connection";
import { isReservedKey } from "@goodbots/domain/secret";
import type { Warning } from "@goodbots/domain/settings";
import { Array, Option, Predicate, Record, Result, Schema, String } from "effect";
import type { Document, LineCounter, Pair } from "yaml";
import { isMap, isNode, isScalar } from "yaml";
import { WorkspaceAgents } from "./agents.ts";
import { Yaml } from "./yaml.ts";

/** What a connection's lines can set. An address alone is short for `{ url }`. */
const Written = Schema.Struct({
  url: Schema.optionalKey(Address),
  token: Schema.optionalKey(LineSecretName),
  client: Schema.optionalKey(
    Schema.Struct({ id: ClientId, secret: Schema.optionalKey(LineSecretName) }),
  ),
  command: Schema.optionalKey(Schema.NonEmptyArray(Schema.NonEmptyString)),
  env: Schema.optionalKey(Schema.Array(LineSecretName)),
  enabled: Schema.optionalKey(Schema.Boolean),
});

/** A secret by its name, for the program to fill in: `Bearer ${LINEAR_TOKEN}`. */
const startsWithReference = (text: string) =>
  /^\s*["']?(?:bearer\s+)?\$\{\w+\}(?![^\s&"',}])/i.test(text);

/** Whether `word` gives a secret after its name: `API_KEY=…`, `Authorization: …`, `?api_key=…`, `{"apiKey": …}`. */
const givesSecret = (word: string) =>
  // An address's host can have any name, and its port isn't a value.
  [...word.replaceAll(/\/\/[^\s/?#]*/g, "//").matchAll(/([\w-]+)["']?\s*[=:]/g)].some(
    ({ 0: mark, 1: name = "", index, input }) =>
      namesSecret(name) && !startsWithReference(input.slice(index + mark.length)),
  );

/** Whether `word` holds an address with a password, or on the web with a user, which can be a token. */
const signsInByAddress = (word: string) =>
  [...word.matchAll(/(\w+):\/\/([^\s/?#:@]*)(?::([^\s/?#]*))?@/g)].some(
    ([, scheme = "", user = "", password = ""]) => {
      const given = password === "" && /^https?$/i.test(scheme) ? user : password;

      return given !== "" && !startsWithReference(given);
    },
  );

/** Whether a secret is written among a program's words. Under a name that tells nothing, goodbots can't see it. */
const holdsSecret = (command: ReadonlyArray<string>) =>
  Array.some(
    command,
    (word, at) =>
      givesSecret(word) ||
      signsInByAddress(word) ||
      /\bbearer\s+[^\s$]/i.test(word) ||
      (word.startsWith("-") && namesSecret(word) && command[at + 1]?.startsWith("-") === false),
  );

const decodeId = Schema.decodeUnknownOption(ConnectionId);
const decodeWritten = Schema.decodeUnknownOption(Written, { onExcessProperty: "error" });

/** What to say of each value goodbots can't use. None repeats the value: it may be a secret. */
const mustBe: Record<keyof typeof Written.fields, string> = {
  url: "`url` must be a web address such as https://mcp.linear.app/mcp, with no password or key in it",
  token:
    "`token` must be the name a secret is saved under, such as LINEAR_TOKEN, never the token itself",
  client:
    "`client` must hold the `id` a service gave the app you registered there, and the name its `secret` is saved under, such as GOOGLE_CLIENT_SECRET, never the secret itself",
  command: "`command` must be a list, a program and what follows it, such as [bunx, some-server]",
  env: "`env` must list the names secrets are saved under, such as [FILES_KEY], never the secrets themselves",
  enabled: "`enabled` must be true or false",
};

/** The connection `node` describes, or what is wrong with it. */
const connectionOf = (
  document: Document.Parsed,
  node: Pair["value"],
): Result.Result<Omit<Connection, "id">, string> => {
  const value = Option.getOrUndefined(Yaml.valueOf(document, node));
  const written = String.isString(value) ? { url: value } : value;

  if (!Predicate.isReadonlyObject(written)) {
    return Result.fail("it must be a web address, or hold a `url` or a `command`");
  }

  const lines = decodeWritten(written);

  if (Option.isNone(lines)) {
    const wrong = Array.findFirst(
      Record.keys(mustBe),
      (name) => name in written && Option.isNone(decodeWritten({ [name]: written[name] })),
    );

    return Result.fail(
      Option.match(wrong, {
        onNone: () => `it can hold only ${Array.join(Record.keys(mustBe), ", ")}`,
        onSome: (name) => mustBe[name],
      }),
    );
  }

  const { url, token, client, command, env, enabled = true } = lines.value;

  const names = [...Array.fromNullishOr(token ?? client?.secret), ...(env ?? [])];

  if (Array.some(names, isReservedKey)) {
    return Result.fail(
      "it names a key goodbots itself uses, which no connection gets: save the service's own under a name such as LINEAR_TOKEN",
    );
  }

  if (command !== undefined && holdsSecret(command)) {
    return Result.fail(
      "a `command` can't hold a secret: list the name it is saved under in `env`, and the program finds it there",
    );
  }

  if (command !== undefined) {
    return url === undefined && token === undefined && client === undefined
      ? Result.succeed({ enabled, reach: Reach.cases.Program.make({ command, env: env ?? [] }) })
      : Result.fail("a `command` takes only `env` and `enabled`");
  }

  if (url === undefined) {
    return Result.fail("it must be a web address, or hold a `url` or a `command`");
  }

  if (env !== undefined) {
    return Result.fail("`env` is only for a `command`");
  }

  if (token !== undefined && client !== undefined) {
    return Result.fail("it takes a `token` or a `client`, not both");
  }

  const web = (signsIn: SignsIn) =>
    Result.succeed({ enabled, reach: Reach.cases.Web.make({ url, signsIn }) });

  if (client !== undefined) {
    return web(SignsIn.cases.Client.make(client));
  }

  return web(
    token === undefined
      ? SignsIn.cases.AsItAsks.make({})
      : SignsIn.cases.Token.make({ name: token }),
  );
};

/**
 * Whether a line goodbots refuses may be a rule in the wrong place, as a block of them indented by mistake. Looking
 * through a value that can't be read, or that holds itself, throws: it may hold one too.
 */
const mayHoldRule = (document: Document.Parsed, { key, value }: Pair) =>
  (isScalar(key) && String.isString(key.value) && WorkspaceAgents.isRulesName(key.value)) ||
  Option.getOrElse(
    Option.flatMap(Yaml.valueOf(document, value), Option.liftThrowable(WorkspaceAgents.holdsRule)),
    () => true,
  );

interface Connections {
  readonly connections: ReadonlyArray<Connection>;
  readonly warnings: ReadonlyArray<Warning>;
}

/** The connections in `document`, whose lines `lines` counts, and a warning for each one goodbots can't use. The others still work. */
export const read = (document: Document.Parsed, lines: LineCounter): Connections => {
  const { contents, errors } = document;

  const sections = isMap(contents)
    ? Array.filter(contents.items, ({ key }) => isScalar(key) && key.value === "connections")
    : [];

  const [section] = sections;

  if (
    section === undefined ||
    (sections.length === 1 && isScalar(section.value) && section.value.value === null)
  ) {
    return { connections: [], warnings: [] };
  }

  if (sections.length > 1 || !isMap(section.value)) {
    return {
      connections: [],
      warnings: [
        {
          field: "connections",
          line:
            isNode(section.key) && section.key.range
              ? lines.linePos(section.key.range[0]).line
              : undefined,
          message:
            "it must be written once, with one `name: address` line per connection, so goodbots uses none",
          hidesRules: Array.some(sections, (pair) => mayHoldRule(document, pair)),
          mayHoldSecret: true,
        },
      ],
    };
  }

  const [warnings, connections] = Array.partition(section.value.items, (pair: Pair) => {
    const { key, value } = pair;
    const id = isScalar(key) ? decodeId(key.value) : Option.none();
    const start = isNode(key) && key.range ? key.range[0] : 0;
    const end = isNode(value) && value.range ? value.range[1] : start;

    /** What goodbots can't read is never repeated, as a secret may be there. */
    const refused = (message: string, field: string) =>
      Result.succeed<Warning>({
        field,
        line: lines.linePos(start).line,
        message,
        hidesRules: mayHoldRule(document, pair),
        mayHoldSecret: true,
      });

    if (isScalar(key) && key.value === "rules") {
      return refused("rules: must not be indented", "connections.rules");
    }

    if (Option.isNone(id)) {
      return refused(
        "a connection's name must be up to 24 lowercase letters and digits, with single dashes between them",
        "connections",
      );
    }

    const field = `connections.${id.value}`;

    // YAML would keep one of the two, and a secret in the other would go unseen.
    if (
      Array.some(
        errors,
        ({ code, pos: [at] }) => code === "DUPLICATE_KEY" && at >= start && at <= end,
      )
    ) {
      return refused("it is written twice, or something in it is", field);
    }

    return Result.match(connectionOf(document, value), {
      onFailure: (why) => refused(why, field),
      onSuccess: (connection) => Result.fail({ id: id.value, ...connection }),
    });
  });

  return { connections, warnings };
};

export * as WorkspaceConnections from "./connections.ts";
