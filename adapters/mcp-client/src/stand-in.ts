import { Predicate, Schema } from "effect";
import { StandInSignIn } from "./stand-in-sign-in.ts";

/** What a client sends, as far as the stand-in reads it. */
const Sent = Schema.Struct({
  id: Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite])),
  /** None in an answer to the server. */
  method: Schema.optionalKey(Schema.String),
  params: Schema.optionalKey(
    Schema.Struct({
      protocolVersion: Schema.optionalKey(Schema.String),
      name: Schema.optionalKey(Schema.String),
      arguments: Schema.optionalKey(
        Schema.Struct({
          word: Schema.optionalKey(Schema.String),
          text: Schema.optionalKey(Schema.String),
        }),
      ),
    }),
  ),
});

type Sent = typeof Sent.Type;

/** The id of a message, which its answer repeats. */
export type Id = Sent["id"];

const decodeSent = Schema.decodeUnknownSync(Sent);

const tools = [
  {
    name: "find_note",
    description: "Finds notes that hold a word.",
    inputSchema: { type: "object", properties: { word: { type: "string" } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "add_note",
    description: "Adds a note.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "notes/archive.all",
    description: "Archives every note.",
    inputSchema: { type: "object" },
  },
];

type Body =
  | { readonly result: Schema.Json }
  | { readonly error: { readonly code: number; readonly message: string } };

const answered = ({ id }: Sent, body: Body, init: ResponseInit = {}) =>
  Response.json({ jsonrpc: "2.0", id: id ?? null, ...body }, init);

const refused = (sent: Sent, status: number, message: string) =>
  answered(sent, { error: { code: -32_600, message } }, { status });

const said = (sent: Sent, text: string, isError = false) =>
  answered(sent, { result: { content: [{ type: "text", text }], isError } });

interface State {
  /** The token it asks for; none asks for nothing. */
  token?: string;
  readonly notes: Array<string>;
  /** How many requests came without its token. */
  refused: number;
  /** Whether it forgets the session of each call, and so refuses it. */
  isForgetful: boolean;
  /** How many calls it refused for that. */
  forgotten: number;
  /** Whether only a call needs you to be signed in, as at Gmail. */
  isListOpen: boolean;
  /** What it answers to a request without its token, such as `Bearer scope="read"`. */
  challenge: string;
  /** What it answers to a GET, by path. A text is where it sends you instead. */
  readonly documents: Map<string, Schema.Json>;
  /** Tools it lists beside its own. */
  readonly others: Array<Schema.Json>;
  /** Answers everything but a call with this status. */
  status?: number;
  /** Answers a call in place of the tools, once the note is added. */
  answer?: (signal: AbortSignal, id: Id) => Response | Promise<Response>;
}

/**
 * An MCP server on this machine that keeps notes in memory, for tests and `dev:offline`. Set what it does next on what
 * it returns, and read there what reached it.
 */
export const serve = (
  options: {
    readonly port?: number;
    readonly version?: string;
    /** Asks for a sign-in, and does it itself. */
    readonly signsIn?: boolean;
  } = {},
) => {
  const sessions = new Set<string>();

  const state: State = {
    notes: [],
    refused: 0,
    isForgetful: false,
    forgotten: 0,
    isListOpen: false,
    challenge: "Bearer",
    documents: new Map(),
    others: [],
  };

  const call = (sent: Sent, signal: AbortSignal) => {
    const { name, arguments: params = {} } = sent.params ?? {};

    if (name === "find_note") {
      return said(sent, state.notes.filter((note) => note.includes(params.word ?? "")).join("\n"));
    }

    if (name === "notes/archive.all") {
      state.notes.length = 0;

      return said(sent, "Archived.");
    }

    if (params.text === undefined) {
      return said(sent, "A note needs its text.", true);
    }

    state.notes.push(params.text);

    return state.answer?.(signal, sent.id) ?? said(sent, "Added.");
  };

  const server = Bun.serve({
    port: options.port ?? 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const session = request.headers.get("mcp-session-id") ?? "";
      const document = state.documents.get(new URL(request.url).pathname);

      const signedIn = await signIn?.answer({
        url: request.url,
        headers: request.headers,
        text: () => request.text(),
      });

      if (signedIn !== undefined) {
        return signedIn;
      }

      if (request.method === "GET" && document !== undefined) {
        return Predicate.isString(document)
          ? new Response(null, { status: 302, headers: { location: document } })
          : Response.json(document);
      }

      const isKnown =
        (state.token === undefined ||
          request.headers.get("authorization") === `Bearer ${state.token}`) &&
        signIn?.knows(request.headers.get("authorization")) !== false;

      const refuse = () => {
        state.refused += 1;

        return new Response(null, {
          status: 401,
          headers: { "www-authenticate": state.challenge },
        });
      };

      if (!isKnown && !state.isListOpen) {
        return refuse();
      }

      if (request.method === "DELETE") {
        sessions.delete(session);

        return new Response(null, { status: 204 });
      }

      if (request.method !== "POST") {
        return new Response(null, { status: 405 });
      }

      const sent = decodeSent(await request.json());

      if (!isKnown && sent.method === "tools/call") {
        return refuse();
      }

      if (state.status !== undefined && sent.method !== "tools/call") {
        return new Response(null, { status: state.status });
      }

      if (sent.method === "initialize") {
        const asked = sent.params?.protocolVersion ?? "";
        const id = crypto.randomUUID();

        sessions.add(id);

        return answered(
          sent,
          {
            result: {
              protocolVersion: options.version ?? asked,
              capabilities: { tools: {} },
              serverInfo: { name: "Notes", version: "1" },
            },
          },
          { headers: { "mcp-session-id": id } },
        );
      }

      if (state.isForgetful && sent.method === "tools/call") {
        sessions.delete(session);
        state.forgotten += 1;
      }

      if (!sessions.has(session)) {
        return refused(sent, session === "" ? 400 : 404, "No such session.");
      }

      if (sent.id === undefined) {
        return new Response(null, { status: 202 });
      }

      if (sent.method === "tools/list") {
        return answered(sent, { result: { tools: [...tools, ...state.others] } });
      }

      return sent.method === "tools/call"
        ? call(sent, request.signal)
        : answered(sent, { error: { code: -32_601, message: "Method not found" } });
    },
  });

  const origin: string = `http://127.0.0.1:${server.port}`;

  const signIn: StandInSignIn.SignIn | undefined =
    options.signsIn === true ? StandInSignIn.make(origin, `${origin}/mcp`) : undefined;

  for (const [path, document] of signIn?.documents ?? []) {
    state.documents.set(path, document);
  }

  return Object.assign(state, {
    url: `${origin}/mcp`,
    /** Who signs you in, when it asks for that. */
    signIn,
    sessions,
    /** Drops every connection. It isn't waited for: Bun waits for an answer that never comes. */
    stop: () => {
      void server.stop(true);
    },
  });
};

export * as StandInServer from "./stand-in.ts";
