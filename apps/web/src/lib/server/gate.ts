/** What a browser that isn't signed in may ask for. `/mcp` has a token of its own. */
const open = new Set([
  "GET /sign-in",
  "POST /sign-in/link",
  "POST /sign-in/passkey/start",
  "POST /sign-in/passkey",
  "GET /api/health",
]);

/**
 * Whether a request needs no device. The path is the one asked for, to the letter, and never `event.url` or
 * `event.route`: a header sets those. A query is refused too, as `?/remote=` runs a form on any page.
 */
export const isOpen = ({ method, url }: Request) => {
  const { pathname, search } = new URL(url);

  return search === "" && open.has(`${method} ${pathname}`);
};

/** Whether a request is for `/mcp`, which lets in agents, by their token, and no browser. */
export const isForAgents = ({ url }: Request) => new URL(url).pathname === "/mcp";

/**
 * Whether another site is behind a request, which your browser sends with your cookie. A link there may open a page here,
 * and nothing more. Kit checks forms and remote functions the same way, but not in dev, and not JSON sent elsewhere.
 */
export const isForeign = ({ method, headers }: Request, origin: string) => {
  const site = headers.get("sec-fetch-site");
  const isRead = method === "GET" || method === "HEAD";

  if (!isRead && headers.get("origin") !== origin) {
    return true;
  }

  // Over plain http, a browser says it only to its own computer: elsewhere goodbots is on https.
  if (site === null || site === "same-origin" || site === "none") {
    return false;
  }

  return !(
    isRead &&
    headers.get("sec-fetch-mode") === "navigate" &&
    headers.get("sec-fetch-dest") === "document"
  );
};

/** The most bytes a request without a device may send: room for what an agent says over `/mcp`. */
export const maxBytes = 2 * 1024 * 1024;

/** The body of a request without a device, or `undefined` once it is longer than `maxBytes`: a length it names can lie. */
export const shortBody = async (body: ReadableStream<Uint8Array<ArrayBuffer>>) => {
  const chunks: Array<Uint8Array<ArrayBuffer>> = [];
  let size = 0;

  for await (const chunk of body) {
    size += chunk.length;

    if (size > maxBytes) {
      return undefined;
    }

    chunks.push(chunk);
  }

  return new Blob(chunks);
};

/** Sends a browser that asks for a page to sign in, with that page after the `#`, which stays out of logs, and tells the code of a page that it has to. */
export const refused = ({ headers, url }: Request) =>
  headers.get("accept")?.includes("text/html")
    ? new Response(null, {
        status: 303,
        headers: { location: `/sign-in#next=${new URL(url).pathname}` },
      })
    : Response.json(
        { type: "error", error: { status: 401, message: "This browser isn't signed in." } },
        { status: 401 },
      );

export * as Gate from "./gate.ts";
