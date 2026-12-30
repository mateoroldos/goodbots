import { FileContent } from "@goodbots/domain/file";
import type { Message, ToolResultPart } from "@goodbots/domain/message";
import { Author } from "@goodbots/domain/message";
import type { WebKey } from "@goodbots/domain/web";
import { FetchFailed, keyOf, urlsIn, WebUrl } from "@goodbots/domain/web";
import type { Approval } from "@goodbots/domain/approval";
import { RuledBy } from "@goodbots/domain/rule";
import { Results } from "../threads/results.ts";
import { Array, Data, Option, Result, Schema } from "effect";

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
 * The site of `url`: its host as written in full, with a port that isn't the scheme's own. Not the domain a
 * registrar sells: telling `user.github.io` from `github.io`, or `example.co.uk` from `co.uk`, takes a list of
 * suffixes that goes stale, and a wrong guess would trust a stranger's pages. A host in full is never wrong; it asks
 * once more for `docs.example.org` after `example.org`. The parser lowercases it and writes other scripts as punycode.
 */
export const siteOf = (url: string) => new URL(url).host.replace(/\.(?=:|$)/, "");

/** Where the thread got an address that it doesn't read on its own. */
export interface Found {
  /** The page that gave it, when one WebFetch read did; or the link that redirects to it. */
  readonly on: Option.Option<WebUrl>;
  /** Whether `on` is a link that redirects to it. */
  readonly redirected: boolean;
}

/** An address as the thread's text gave it. */
interface Written {
  readonly url: WebUrl;
  /** Whether a fetch of it runs on its own, whatever its site: you wrote it, or a search gave it as a result. */
  readonly own: boolean;
  /** Whether it makes its site trusted. */
  readonly site: boolean;
  readonly found: Found;
}

const nowhere: Found = { on: Option.none(), redirected: false };

/** An address you wrote, or a search gave: its site is trusted unless the search was `induced`. */
const yours =
  (induced: boolean) =>
  (url: WebUrl): Written => ({ url, own: true, site: !induced, found: nowhere });

const failure = Schema.decodeUnknownOption(FetchFailed);

const webUrl = Schema.decodeUnknownOption(WebUrl);

/**
 * One result's line in a search's frame, as `WebTools` writes it: its number, its title, then its address. A title
 * holds no `]` there and an address no `)`, so neither can write a second one.
 */
const hitLine = /^\d+\. \[[^\]\n]*\]\(([^)\s]+)\)$/gm;

/** The line of a fetched page's frame that holds its address, the frame's first. */
const addressLine = /^Address: (\S+)\n/;

/** What a thread holds of the web. */
export interface Addresses {
  /** Each address held, by its key, in the spelling to read it in. */
  readonly spellings: ReadonlyMap<WebKey, WebUrl>;
  /** The addresses only a page or a redirect gave, each with where it was found. */
  readonly found: ReadonlyMap<WebKey, Found>;
  /** The sites the thread trusts: those of the addresses you wrote or a search gave, and those you allowed. */
  readonly sites: ReadonlySet<string>;
}

/** Whether `name` gives back what a model may have written: more of a result, a schedule, or what is on a Board. */
const givesBack = (name: string) =>
  Results.readsAgain(name) || name === "ListSchedules" || name === "ReadBoard";

/**
 * What a thread holds: the addresses you wrote, or its schedule asks with, which its tools take only from you or a
 * search; and the ones the outside wrote in what a tool read there. Takes the whole stored thread, so an address stays
 * held after a summary, and whether or not the model was shown it. `allowed` are the sites you allowed for the thread.
 *
 * Nothing the model wrote counts, or it could hold any address by writing it: not its text, its calls, a summary, a
 * failure (which repeats the address asked for), a result of a tool that reads nothing outside (which repeats what
 * it was given), or what a tool gives back that a model may have written, as ReadFile and ReadBoard do.
 *
 * A search made in a turn after that turn read a page holds its results, and trusts no site for them: the page may
 * have asked for the search, with words only its author's site answers. Where a fetch stopped at a redirect, the
 * address it leads to is held as a page's link is. A memory or a status given with your message, with outside text
 * behind it, counts as a page read in that turn, and so does a file you sent with it: either can ask for a search as
 * well as a page can.
 *
 * An address you wrote or a search gave as a result makes its site trusted. One that only a page gave doesn't, nor
 * one a result's title or extract names: a page can list a link for each letter, and have the model spell your notes
 * by the links it follows.
 *
 * Each key comes with the address as it was first written, or as first written with https when any was. A fetch
 * must go to that spelling, never to the model's: two spellings share a key where the difference carries nothing to
 * a reader, but a site can read which was sent.
 */
export const of = (history: ReadonlyArray<Message>, allowed: Iterable<string> = []): Addresses => {
  // The turns that read a page so far, or were given what may repeat one: a search a page may have asked for trusts no site.
  const read = new Set<string>();

  const written = Array.flatMap(history, ({ author, turnId, parts }) =>
    Array.flatMap(parts, (part): ReadonlyArray<Written> => {
      if (part.type === "text") {
        return Author.isAnyOf(["You", "Schedule"])(author)
          ? Array.map(urlsIn(part.text), yours(false))
          : [];
      }

      if (
        (part.type === "file" && !FileContent.guards.VoiceNote(part.content)) ||
        (part.type === "context" && part.given !== undefined)
      ) {
        read.add(turnId);
      }

      if (part.type !== "tool-result" || part.readOutside !== true) {
        return [];
      }

      if (givesBack(part.name)) {
        // More of a page, perhaps: the search after it trusts no site.
        read.add(turnId);

        return [];
      }

      if (part.isFailure) {
        // What a site answered, where it redirects, reached the model.
        read.add(turnId);

        // Where a page redirects, which its site chose: held, as a link that asks for its site.
        return part.name === "WebFetch"
          ? Array.fromOption(
              Option.flatMap(failure(part.result), ({ url, to }) =>
                Option.map(Option.flatMap(Option.fromNullishOr(to), webUrl), (target) => ({
                  url: target,
                  own: false,
                  site: false,
                  found: { on: webUrl(url), redirected: true },
                })),
              ),
            )
          : [];
      }

      const text = outside(part);

      if (part.name === "WebSearch") {
        // A search's own results, not an address a result's title or extract names: the page behind it wrote those.
        const hits = Array.filterMap([...text.matchAll(hitLine)], ([, address]) =>
          Result.fromOption(webUrl(address), () => undefined),
        );

        return [
          ...Array.map(hits, yours(read.has(turnId))),
          ...Array.map(urlsIn(text), (url) => ({ url, own: false, site: false, found: nowhere })),
        ];
      }

      read.add(turnId);

      // A fetched page's own address, on the line goodbots wrote; never one its text names.
      const on =
        part.name === "WebFetch"
          ? Option.flatMap(Option.fromNullishOr(addressLine.exec(text)?.[1]), webUrl)
          : Option.none();

      return Array.map(urlsIn(text), (url) => ({
        url,
        own: false,
        site: false,
        found: { on, redirected: false },
      }));
    }),
  );

  const spellings = new Map<WebKey, WebUrl>();
  const found = new Map<WebKey, Found>();
  const sites = new Set(allowed);

  for (const { url, own, site, found: where } of written) {
    const key = keyOf(url);
    const kept = spellings.get(key);

    // The first spelling stays, but an https one replaces an http one: a page mustn't move your address to plain http.
    if (kept === undefined || (/^http:/i.test(kept) && /^https:/i.test(url))) {
      spellings.set(key, url);
    }

    if (site) {
      sites.add(siteOf(url));
    }

    if (own) {
      found.delete(key);
    } else if (kept === undefined) {
      found.set(key, where);
    }
  }

  return { spellings, found, sites };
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

/** What a WebFetch of an address may do on its own. */
export type Verdict = Data.TaggedEnum<{
  /** Read `url`, the spelling the thread holds. */
  readonly Held: { readonly url: WebUrl };
  /** A page gave it, on a `site` the thread doesn't trust: ask you whether to allow the site. */
  readonly NewSite: { readonly url: WebUrl; readonly site: string; readonly found: Found };
  /** The thread doesn't hold it: ask you first. */
  readonly Ask: Record<never, never>;
  /** The thread doesn't hold it, and it looks like it carries `secret`: refused, so that no card tempts you. */
  readonly Refuse: { readonly secret: string };
}>;

export const Verdict = Data.taggedEnum<Verdict>();

/**
 * The verdict for `url` in a thread that holds `held`. An address you wrote or a search gave runs: it carries
 * nothing of the model's. So does one a page gave, on a site the thread trusts. On any other site it asks, once for
 * the site: which of a page's links the model follows can carry what it read.
 */
export const verdict = (held: Addresses, url: WebUrl): Verdict => {
  const key = keyOf(url);
  const spelling = held.spellings.get(key);

  if (spelling === undefined) {
    return Option.match(secretIn(url), {
      onNone: () => Verdict.Ask(),
      onSome: (secret) => Verdict.Refuse({ secret }),
    });
  }

  const found = held.found.get(key);
  const site = siteOf(spelling);

  return found === undefined || held.sites.has(site)
    ? Verdict.Held({ url: spelling })
    : Verdict.NewSite({ url: spelling, site, found });
};

/** Whether `url` is one you wrote, or a search gave on a site it makes trusted: not one only a page or the model gave. */
export const isYours = ({ spellings, found, sites }: Addresses, url: WebUrl) => {
  const key = keyOf(url);
  const spelling = spellings.get(key);

  return spelling !== undefined && !found.has(key) && sites.has(siteOf(spelling));
};

/** The sites you allowed for a thread: the site of each call you approved that asked for one. */
export const allowed = (approvals: ReadonlyArray<Approval>) =>
  Array.filterMap(approvals, ({ status, ruledBy }) =>
    status === "approved" && ruledBy !== undefined && RuledBy.guards.NewSite(ruledBy)
      ? Result.succeed(ruledBy.site)
      : Result.failVoid,
  );

/**
 * `held`, once you approved a call for `url`. An address the thread didn't hold is held as one you gave. One a page
 * gave stays a page's link, on a site that is trusted now: its redirects are followed onto trusted sites only, as
 * before you approved it. One the thread doesn't hold that seems to carry a secret isn't added, as no approval is
 * asked for it.
 */
export const approving = (held: Addresses, url: WebUrl): Addresses => {
  const key = keyOf(url);
  const written = held.spellings.get(key);

  if (written === undefined && Option.isSome(secretIn(url))) {
    return held;
  }

  return written === undefined
    ? { ...held, spellings: new Map([...held.spellings, [key, url]]) }
    : { ...held, sites: new Set([...held.sites, siteOf(written)]) };
};

/** A thread that holds nothing. */
export const nothing: Addresses = { spellings: new Map(), found: new Map(), sites: new Set() };

export * as Held from "./held.ts";
