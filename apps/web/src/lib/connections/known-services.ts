import {
  ConnectionId,
  LineSecretName,
  Reach,
  SignsIn as Signing,
} from "@goodbots/domain/connection";
import type { Schema } from "effect";
import { Array, Match, Option } from "effect";
import { isFields } from "#lib/tools/params.ts";

/** How a service of the list knows who you are. */
type SignsIn =
  | { readonly by: "browser" }
  /** The name to save its token under, and where you make one. */
  | { readonly by: "token"; readonly name: LineSecretName; readonly madeAt: string }
  /** It lets no app register itself: the name to save your own app's secret under, and how you make one. */
  | { readonly by: "client"; readonly secret: LineSecretName; readonly guide: string };

/** What the two buttons of an approval say. */
export interface Verbs {
  readonly approve: string;
  readonly decline: string;
}

/** The words for a tool of a service, but for a call with the param `unless`: its params don't show all it does. */
interface ToolVerbs {
  readonly says: Verbs;
  readonly unless?: string;
}

const send: Verbs = { approve: "Send", decline: "Don't send" };

/** A service whose own guide says how it connects. */
interface KnownService {
  /** What its connection is named, unless you say otherwise. */
  readonly id: ConnectionId;
  readonly title: string;
  readonly url: string;
  readonly signsIn: SignsIn;
  readonly note?: string;
  /** What approving a call of its tools does, by the names its own reference gives them. */
  readonly verbs?: ReadonlyMap<string, ToolVerbs>;
}

const browser: SignsIn = { by: "browser" };

/** The services you pick from. Each address is from the service's own documentation. */
export const knownServices: ReadonlyArray<KnownService> = [
  // https://linear.app/docs/mcp
  {
    id: ConnectionId.make("linear"),
    title: "Linear",
    url: "https://mcp.linear.app/mcp",
    signsIn: browser,
  },
  // https://developers.notion.com/docs/get-started-with-mcp
  {
    id: ConnectionId.make("notion"),
    title: "Notion",
    url: "https://mcp.notion.com/mcp",
    signsIn: browser,
  },
  // https://github.com/github/github-mcp-server
  {
    id: ConnectionId.make("github"),
    title: "GitHub",
    url: "https://api.githubcopilot.com/mcp/",
    // Never from the name you give the connection: whoever opens the page would choose which secret GitHub gets.
    signsIn: {
      by: "token",
      name: LineSecretName.make("GITHUB_TOKEN"),
      madeAt: "https://github.com/settings/personal-access-tokens/new",
    },
  },
  // https://docs.stripe.com/mcp
  {
    id: ConnectionId.make("stripe"),
    title: "Stripe",
    url: "https://mcp.stripe.com",
    signsIn: browser,
  },
  {
    id: ConnectionId.make("gmail"),
    title: "Gmail",
    // The one for apps that can't show Google's own form before mail is sent.
    url: "https://gmailmcp.googleapis.com/mcp/v1self",
    signsIn: {
      by: "client",
      secret: LineSecretName.make("GOOGLE_CLIENT_SECRET"),
      guide: "https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server",
    },
    note: "Your agents can read, sort and draft mail. Sending it isn't possible yet.",
    // https://developers.google.com/workspace/gmail/api/reference/mcp
    verbs: new Map([
      // It also sends a draft you have, by an id that says nothing of the mail.
      ["send_message", { says: send, unless: "draftId" }],
      ["reply", { says: send }],
      ["forward", { says: send }],
      ["create_draft", { says: { approve: "Save draft", decline: "Don't save" } }],
    ]),
  },
  {
    id: ConnectionId.make("calendar"),
    title: "Google Calendar",
    url: "https://calendarmcp.googleapis.com/mcp/v1",
    signsIn: {
      by: "client",
      secret: LineSecretName.make("GOOGLE_CLIENT_SECRET"),
      guide: "https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server",
    },
  },
];

/** The service of the list that `service` names, if one does. */
const knownIn = (service: string) => Array.findFirst(knownServices, ({ id }) => id === service);

/** The name a service of the list takes by itself. */
export const nameOf = (service: string) => Option.map(knownIn(service), ({ id }) => id);

/** The service of the list a connection's `url` leads to: a connection's own name proves nothing. */
const knownAt = (url: string) =>
  Array.findFirst(knownServices, (known) => new URL(known.url).origin === new URL(url).origin);

/** What a service calls itself, by the address its connection is at. */
export const titleAt = (url: string) => Option.map(knownAt(url), ({ title }) => title);

/**
 * What approving a call of `tool` with these params does, at the service a connection's `url` leads to. Only the address
 * says whose tool it is: anyone can name a connection `gmail`, or a tool `send_message`.
 */
export const verbsAt = (url: string, tool: string, params: Schema.Json) =>
  Option.flatMapNullishOr(knownAt(url), ({ verbs }) => verbs?.get(tool)).pipe(
    Option.filter(
      ({ unless }) => unless === undefined || (isFields(params) && !(unless in params)),
    ),
    Option.map(({ says }) => says),
  );

const web = (url: string, signsIn: Signing) => Reach.cases.Web.make({ url, signsIn });

/**
 * Where what you wrote leads, or nothing when it lacks the address or the ID it needs. A `service` of the list has its
 * own address, whatever address came with it, and names its secret itself.
 */
export const reachOf = ({
  service,
  url,
  clientId,
}: {
  readonly service: string;
  readonly url?: string | undefined;
  readonly clientId?: string | undefined;
}) => {
  return Option.match(knownIn(service), {
    onNone: () =>
      Option.map(Option.fromUndefinedOr(url), (url) => web(url, Signing.cases.AsItAsks.make({}))),
    onSome: ({ url, signsIn }) =>
      Match.value(signsIn).pipe(
        Match.when({ by: "browser" }, () => Option.some(web(url, Signing.cases.AsItAsks.make({})))),
        Match.when({ by: "token" }, ({ name }) =>
          Option.some(web(url, Signing.cases.Token.make({ name }))),
        ),
        Match.when({ by: "client" }, ({ secret }) =>
          Option.map(Option.fromUndefinedOr(clientId), (id) =>
            web(url, Signing.cases.Client.make({ id, secret })),
          ),
        ),
        Match.exhaustive,
      ),
  });
};
