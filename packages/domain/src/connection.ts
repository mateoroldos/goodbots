import { Option, Schema } from "effect";
import type { SourceProblem } from "./tool-problem.ts";
import { SecretFault, SecretName, secretProblem } from "./secret.ts";

/** The connection's name in `goodbots.yaml`, which starts its tools' names: `linear` for `linear__create_issue`. */
export const ConnectionId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), Schema.isMaxLength(24)),
  Schema.brand("ConnectionId"),
);

export type ConnectionId = typeof ConnectionId.Type;

const separator = "__";

/** What the names of a connection's tools start with: `linear__`. */
export const toolPrefix = (id: string) => `${id}${separator}`;

/** The connection and the tool that a name such as `linear__create_issue` is made of. */
export const partsOf = (tool: string) => {
  const end = tool.indexOf(separator);

  return end > 0
    ? Option.some({ connection: tool.slice(0, end), tool: tool.slice(end + separator.length) })
    : Option.none();
};

/** Whether a tool of this name is a connection's. A tool of yours has no `_`. */
export const isOfConnection = (tool: string) => tool.includes(separator);

/** A secret's name on a connection's line, such as `LINEAR_TOKEN`. It needs a `_`, which few keys pasted here by mistake fit. */
export const LineSecretName = SecretName.check(
  Schema.isPattern(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/),
  Schema.isMaxLength(64),
);

export type LineSecretName = typeof LineSecretName.Type;

/** Whether something called `name` is a secret: `api_key`, `--access-token`. */
export const namesSecret = (name: string) =>
  /(?:key|token|secret|password|passwd|pwd|auth|authorization|bearer|credentials?|signature|sig|jwt)$/i.test(
    name,
  );

/** A web address that holds no sign-in: no user or password, and no key among what follows its `?`. */
export const Address = Schema.String.check(
  Schema.makeFilter((text: string) => {
    const url = URL.parse(text);

    return (
      url !== null &&
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === "" &&
      !text.includes("#") &&
      ![...url.searchParams.keys()].some(namesSecret)
    );
  }),
);

/** What a service calls an app you registered there yourself. It is no secret, and Google's secrets are refused by sight. */
export const ClientId = Schema.String.check(
  Schema.isPattern(/^(?!GOCSPX-)[\w.~:/-]+$/),
  Schema.isMaxLength(256),
);

/** How a service on the web knows it's you. */
export const SignsIn = Schema.TaggedUnion({
  /** Its line says nothing of it: the service asks nothing, or says what it wants. */
  AsItAsks: {},
  /** With a token you made there. */
  Token: { name: LineSecretName },
  /** With your browser, as an app you registered there: some services let none register itself. */
  Client: { id: ClientId, secret: Schema.optionalKey(LineSecretName) },
});

export type SignsIn = typeof SignsIn.Type;

export const Reach = Schema.TaggedUnion({
  Web: { url: Address, signsIn: SignsIn },
  /** A program goodbots runs on this machine, given these secrets in its environment. */
  Program: {
    command: Schema.NonEmptyArray(Schema.NonEmptyString),
    env: Schema.Array(LineSecretName),
  },
});

export type Reach = typeof Reach.Type;

/** An address, and how the service there knows it's you. */
export type WebReach = typeof Reach.cases.Web.Type;

/** A program goodbots runs, and the secrets it is given. */
export type ProgramReach = typeof Reach.cases.Program.Type;

/** A service agents get tools from, as `goodbots.yaml` names it. */
export const Connection = Schema.Struct({
  id: ConnectionId,
  /** Off keeps its line and gives no tools. */
  enabled: Schema.Boolean,
  reach: Reach,
});

export type Connection = typeof Connection.Type;

/** What you did to a connection in goodbots, in the words that come before its name. */
export const ConnectionChange = Schema.Literals(["added", "turned on", "turned off", "removed"]);

export type ConnectionChange = typeof ConnectionChange.Type;

/** What you can do to a connection that is there. */
export type ConnectionEdit = Exclude<ConnectionChange, "added">;

/** `goodbots.yaml` has a connection of this name already, or a line for one that goodbots can't read. */
export class ConnectionIdTaken extends Schema.TaggedError<
  ConnectionIdTaken,
  { readonly brand: unique symbol }
>()("ConnectionIdTaken", { connectionId: ConnectionId }, { httpApiStatus: 409 }) {}

/** `goodbots.yaml` has no line for this connection, or one goodbots can't read. */
export class ConnectionNotFound extends Schema.TaggedError<
  ConnectionNotFound,
  { readonly brand: unique symbol }
>()("ConnectionNotFound", { connectionId: ConnectionId }, { httpApiStatus: 404 }) {}

/** Its address isn't a public one with https, and you add any other in `goodbots.yaml` yourself. */
export class AddressNotPublic extends Schema.TaggedError<
  AddressNotPublic,
  { readonly brand: unique symbol }
>()("AddressNotPublic", {}, { httpApiStatus: 400 }) {}

/** No address has this name now, as far as goodbots can tell. */
export class AddressUnknown extends Schema.TaggedError<
  AddressUnknown,
  { readonly brand: unique symbol }
>()("AddressUnknown", {}, { httpApiStatus: 400 }) {}

const reasons = {
  NeedsSecret: SecretFault.fields,
  /** It wants to know who you are: you never signed in, or the sign-in ended. */
  NeedsSignIn: { why: Schema.Literals(["never", "ended"]) },
  NoAnswer: {},
  /** It answered, but not as an MCP server does. */
  BadAnswer: { status: Schema.optionalKey(Schema.Int) },
  /** It sent goodbots to another address, which goodbots never follows: a token would go along. */
  Moved: { to: Schema.String },
  /** Its address leads to one goodbots never reaches: `169.254.169.254, cloud metadata`. */
  Blocked: { note: Schema.String },
  /** Without https, a token could be read on its way over the web. */
  NeedsHttps: {},
  CannotStart: { program: Schema.String },
  /** Its program ended by itself. `said` is the end of what it printed, without its secrets. */
  Stopped: { said: Schema.String },
  /** goodbots itself failed. */
  Broke: {},
};

/** Why goodbots isn't connected to a service it tried. */
export const Disconnected = Schema.TaggedUnion(reasons);

export type Disconnected = typeof Disconnected.Type;

/** How a connection stands. */
export const ConnectionState = Schema.TaggedUnion({
  /** Its line turns it off. */
  Off: {},
  /** goodbots is trying for the first time. */
  Connecting: {},
  Connected: {},
  ...reasons,
});

export type ConnectionState = typeof ConnectionState.Type;

/** The name to save the token of the connection `id` under: `LINEAR_TOKEN`. */
const tokenName = (id: ConnectionId) => {
  const name = id.toUpperCase().replaceAll("-", "_");

  // A secret's name starts with a letter.
  return /^[A-Z]/.test(name) ? `${name}_TOKEN` : `TOKEN_${name}`;
};

/** What to do about a service that lets no app register itself. */
export const tokenAdvice = (id: ConnectionId) =>
  `Make a token there, and write \`token: ${tokenName(id)}\` on its line in goodbots.yaml.`;

/** What keeps goodbots from a connection, in sentences for the person, who saves secrets in `folder`, an absolute path. */
export const problemOf = (why: Disconnected, folder: string): SourceProblem =>
  Disconnected.match(why, {
    NeedsSecret: (fault): SourceProblem => secretProblem(fault, folder),
    NeedsSignIn: ({ why }) => ({
      why: why === "ended" ? "Your sign-in ended." : "You haven't signed in to it yet.",
      fix: `Sign in${why === "ended" ? " again" : ""} on the Tools page.`,
    }),
    NoAnswer: () => ({ why: "It didn't answer." }),
    BadAnswer: ({ status }) =>
      status !== undefined && status >= 500
        ? { why: `It answered ${status}.` }
        : status === 403
          ? { why: "It doesn't let you use it: it answered 403." }
          : {
              why: `It answered${status === undefined ? "" : ` ${status}`}, but not in a way goodbots can read as an MCP server.`,
              fix: "Check that it leads to an MCP server.",
            },
    Moved: ({ to }) => ({
      why: `It sent goodbots on to ${to}.`,
      fix: "Change its address if you trust that one.",
    }),
    Blocked: ({ note }) => ({
      why: `Its address leads to one goodbots never reaches (${note}).`,
      fix: "Check its address.",
    }),
    NeedsHttps: () => ({
      why: "Its address is on the web and starts with http:, so anyone on the way could read what goodbots sends.",
      fix: "Start it with https:.",
    }),
    CannotStart: ({ program }) => ({
      why: "goodbots can't start its program.",
      fix: `Install \`${program}\` where goodbots runs, or write its full path.`,
      agentFix: "Install it where goodbots runs, or write its full path.",
    }),
    Stopped: ({ said }) =>
      said === ""
        ? {
            why: "Its program stopped, and didn't say why.",
            fix: "Run its command yourself, in the workspace folder, to see what happens.",
          }
        : { why: `Its program stopped, and said: ${said}` },
    Broke: () => ({ why: "goodbots broke while it connected, and the log says how." }),
  });
