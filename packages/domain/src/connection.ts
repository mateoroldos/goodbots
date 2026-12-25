import { Schema } from "effect";
import { SecretFault } from "./secret.ts";

/** The connection's name in `goodbots.yaml`, which starts its tools' names: `linear` for `linear__create_issue`. */
export const ConnectionId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), Schema.isMaxLength(24)),
  Schema.brand("ConnectionId"),
);

export type ConnectionId = typeof ConnectionId.Type;

/** What the names of a connection's tools start with: `linear__`. */
export const toolPrefix = (id: string) => `${id}__`;

/** Whether a tool of this name is a connection's. A tool of yours has no `_`. */
export const isOfConnection = (tool: string) => tool.includes(toolPrefix(""));

/** The name a secret is saved under, such as `LINEAR_TOKEN`. It needs a `_`, which few keys pasted here by mistake fit. */
export const SecretName = Schema.String.check(
  Schema.isPattern(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/),
  Schema.isMaxLength(64),
);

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

/** How a service on the web knows it's you. */
export const SignsIn = Schema.TaggedUnion({
  /** Its line says nothing of it: the service asks nothing, or says what it wants. */
  AsItAsks: {},
  /** With a token you made there. */
  Token: { name: SecretName },
});

export type SignsIn = typeof SignsIn.Type;

export const Reach = Schema.TaggedUnion({
  Web: { url: Address, signsIn: SignsIn },
  /** A program goodbots runs on this machine, given these secrets in its environment. */
  Program: { command: Schema.NonEmptyArray(Schema.NonEmptyString), env: Schema.Array(SecretName) },
});

export type Reach = typeof Reach.Type;

/** An address, and how the service there knows it's you. */
export type WebReach = typeof Reach.cases.Web.Type;

/** A service agents get tools from, as `goodbots.yaml` names it. */
export const Connection = Schema.Struct({
  id: ConnectionId,
  /** Off keeps its line and gives no tools. */
  enabled: Schema.Boolean,
  reach: Reach,
});

export type Connection = typeof Connection.Type;

/** Why goodbots isn't connected to a service it tried. */
export const Disconnected = Schema.TaggedUnion({
  NeedsSecret: SecretFault.fields,
  /** It wants to know who you are, and goodbots has no token for it. */
  NeedsSignIn: {},
  NoAnswer: {},
  /** It answered, but not as an MCP server does. */
  BadAnswer: { status: Schema.optionalKey(Schema.Int) },
  /** It sent goodbots to another address, which goodbots never follows: a token would go along. */
  Moved: { to: Schema.String },
  /** Its address leads to one goodbots never reaches: `169.254.169.254, cloud metadata`. */
  Blocked: { note: Schema.String },
  /** Without https, a token could be read on its way over the web. */
  NeedsHttps: {},
});

export type Disconnected = typeof Disconnected.Type;
