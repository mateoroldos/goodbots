import type { Message, ToolResultPart } from "@goodbots/domain/message";
import { Author } from "@goodbots/domain/message";
import type { WebKey, WebUrl } from "@goodbots/domain/web";
import { keyOf, urlsIn } from "@goodbots/domain/web";
import { Array, Option, Schema } from "effect";

/** The tools whose results goodbots frames: what the web wrote is between the markers, the rest is goodbots' own. */
const framed = new Set(["WebSearch", "WebFetch"]);

/** A frame's opening marker, with its random id. */
const opening = /^<<<web ([0-9a-f]{8})>>>\n/m;

const isText = Schema.is(Schema.String);

/**
 * The text of a result that the outside wrote, where addresses count: for a framed one, from its opening marker to
 * the last closing marker with the same id, which a page can't know.
 */
const outside = ({ name, result }: ToolResultPart) => {
  const text = isText(result) ? result : (JSON.stringify(result) ?? "");

  if (!framed.has(name)) {
    return text;
  }

  const opened = opening.exec(text);
  const from = opened === null ? -1 : opened.index + opened[0].length;
  const to = opened === null ? -1 : text.lastIndexOf(`\n<<<end web ${opened[1]}>>>`);

  return to >= from && from >= 0 ? text.slice(from, to) : "";
};

/**
 * The addresses a thread holds: the ones you wrote, and the ones the outside wrote in what a tool read there. Takes
 * the whole stored thread, so an address stays held after a summary, and whether or not the model was shown it.
 *
 * Nothing the model wrote counts, or it could hold any address by writing it: not its text, its calls, a summary, a
 * failure (which repeats the address asked for), a result of a tool that reads nothing outside (which repeats what
 * it was given), or the page of a result ReadResult gives again.
 *
 * Each key comes with the address as it was first written, or as first written with https when any was. A fetch must go to that spelling, never to the model's:
 * two spellings share a key where the difference carries nothing to a reader, but a site can read which was sent.
 */
export const of = (history: ReadonlyArray<Message>): ReadonlyMap<WebKey, WebUrl> => {
  const written = Array.flatMap(history, ({ author, parts }) =>
    Array.flatMap(parts, (part) => {
      if (part.type === "text") {
        return Author.guards.You(author) ? urlsIn(part.text) : [];
      }

      return part.type === "tool-result" &&
        !part.isFailure &&
        part.readOutside === true &&
        part.name !== "ReadResult"
        ? urlsIn(outside(part))
        : [];
    }),
  );

  const held = new Map<WebKey, WebUrl>();

  // The first spelling stays, but an https one replaces an http one: a page mustn't move your address to plain http.
  for (const url of written) {
    const key = keyOf(url);
    const kept = held.get(key);

    if (kept === undefined || (/^http:/i.test(kept) && /^https:/i.test(url))) {
      held.set(key, url);
    }
  }

  return held;
};

/** Parameter names that carry a credential. */
const secretNames = new Set([
  "key",
  "api_key",
  "apikey",
  "api-key",
  "token",
  "access_token",
  "id_token",
  "refresh_token",
  "auth",
  "authorization",
  "secret",
  "client_secret",
  "password",
  "passwd",
  "pwd",
  "sig",
  "signature",
  "x-amz-signature",
  "x-amz-credential",
  "x-amz-security-token",
  "jwt",
  "session",
  "sessionid",
]);

/** How well-known keys begin, and the shape of a JWT. */
const keyStart =
  /(?<![A-Za-z])(?:sk-[\w-]{8}|sk_(?:live|test)_|gh[pousr]_|github_pat_|xox[abprs]-|AIza[\w-]{8}|AKIA[0-9A-Z]{8}|ya29\.[\w-]{10}|eyJ[\w-]+\.[\w-]+\.)/;

/** The bits each character of `text` carries: about 4 for hex, near 6 for base64 of anything. */
const entropy = (text: string) => {
  const counts = new Map<string, number>();

  for (const character of text) {
    counts.set(character, (counts.get(character) ?? 0) + 1);
  }

  return Array.reduce([...counts.values()], 0, (bits, count) => {
    const share = count / text.length;

    return bits - share * Math.log2(share);
  });
};

/** A word or a number, as the pieces of a page's name are: `Quick`, `fox`, `2026`. */
const wordlike = /^(?:[A-Za-z][a-z]*|\d+)$/;

/**
 * Whether `text` holds a long run that reads as encoded data: base64 of your notes, not a commit id, a UUID or a
 * page's name in words.
 */
const opaque = (text: string) =>
  Array.some(text.match(/[\w+/=-]{32,}/g) ?? [], (run) => {
    const rest = Array.join(
      Array.filter(run.split(/[-_]/), (piece) => !wordlike.test(piece)),
      "",
    );

    return (
      rest.length >= 32 &&
      /[a-z]/.test(rest) &&
      /[A-Z]/.test(rest) &&
      /\d/.test(rest) &&
      entropy(rest) >= 4.2
    );
  });

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    // A stray `%`: judged as written.
    return text;
  }
};

/**
 * What in `url` looks like a secret, for the sentence the model reads; nothing when nothing does. Meant for an
 * address the thread doesn't hold, which the model may have built to send something out: it errs towards finding
 * one, and a plain-text secret passes it, so such an address still asks.
 */
export const secretIn = (url: WebUrl): Option.Option<string> => {
  const { username, password, hostname, pathname, searchParams } = new URL(url);

  if (username !== "" || password !== "") {
    return Option.some("a user name or a password");
  }

  const named = Array.findFirst(
    [...searchParams],
    ([name, value]) => value !== "" && secretNames.has(name.toLowerCase()),
  );

  if (Option.isSome(named)) {
    return Option.some(`a parameter named ${named.value[0].toLowerCase()}`);
  }

  const parts = [
    ...hostname.split("."),
    ...pathname.split("/").map(decoded),
    ...[...searchParams].flatMap(([name, value]) => [name, value]),
  ];

  if (Array.some(parts, (part) => keyStart.test(part))) {
    return Option.some("what looks like a key");
  }

  return Array.some(parts, opaque) ? Option.some("a long run of encoded text") : Option.none();
};

/** What a WebFetch of an address may do on its own: run, ask you first, or be refused. */
export type Verdict = "held" | "ask" | "refuse";

/**
 * The verdict for `url` in a thread that holds `held`. A held address runs: you or the outside wrote it, so it
 * carries nothing of the model's. Any other asks you, but for one that looks like it carries a secret, which is
 * refused so that no card tempts you to approve it.
 */
export const verdict = (held: ReadonlyMap<WebKey, WebUrl>, url: WebUrl): Verdict => {
  if (held.has(keyOf(url))) {
    return "held";
  }

  return Option.isSome(secretIn(url)) ? "refuse" : "ask";
};

export * as Held from "./held.ts";
