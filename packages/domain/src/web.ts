import { Schema } from "effect";

/** Why `raw` isn't an address a web tool opens, as a sentence for the model; nothing when it is one. */
const refusal = (raw: string) => {
  // `URL` would take these and drop or escape them: the address as written must be the one opened.
  if (/[\s\\\p{Cc}\p{Cf}]/u.test(raw)) {
    return "A web address has no spaces, line breaks, backslashes or control characters.";
  }

  if (!URL.canParse(raw)) {
    return "This isn't a web address. Write it whole, such as https://example.org/page.";
  }

  const { protocol, username, password } = new URL(raw);

  // `https:example.org` parses too, as https://example.org/.
  if ((protocol !== "http:" && protocol !== "https:") || !/^https?:\/\//i.test(raw)) {
    return "A web address starts with http:// or https://.";
  }

  return username === "" && password === ""
    ? undefined
    : "A web address can't carry a user name or a password.";
};

/** An address a web tool may open: http or https, with no user name or password, at most 2,048 characters. */
export const WebUrl = Schema.String.check(
  Schema.isMaxLength(2048),
  Schema.makeFilter((raw) => refusal(raw)),
).pipe(Schema.brand("WebUrl"));

export type WebUrl = typeof WebUrl.Type;

/**
 * What makes two addresses the same page for goodbots: the host with its port, the path and the query, without the
 * scheme.
 */
export const WebKey = Schema.String.pipe(Schema.brand("WebKey"));

export type WebKey = typeof WebKey.Type;

/**
 * The key of `url`. Addresses that differ only in ways that carry nothing share one: the scheme, the fragment, the
 * host's case and trailing dot, a default port, dot segments, one trailing slash, and an escape of a character that
 * needs none (`%7E` for `~`, `%28` for a parenthesis in the path). The query stays as written, in its order: a
 * parameter dropped here would be a place to send text unseen. `www.example.org` and `example.org` are different
 * hosts.
 */
export const keyOf = (url: WebUrl): WebKey => {
  const { hostname, port, pathname, search } = new URL(url);

  const path = pathname
    .replaceAll(/%[0-9a-f]{2}/gi, (escape) => {
      const character = String.fromCodePoint(Number.parseInt(escape.slice(1), 16));

      return /[\w.~()-]/.test(character) ? character : escape;
    })
    .replace(/(?<=.)\/$/, "");

  return WebKey.make(
    `${hostname.replace(/\.$/, "")}${port === "" ? "" : `:${port}`}${path}${search}`,
  );
};

const isWebUrl = Schema.is(WebUrl);

/**
 * `found` without the sentence's punctuation after it, and without a `)` that closes more than it opens. One pass
 * from the end: a page can write a very long run of them.
 */
const trimmed = (found: string) => {
  let end = found.length;
  let spare = found.replaceAll(/[^)]/g, "").length - found.replaceAll(/[^(]/g, "").length;

  while (end > 0) {
    const last = found[end - 1] ?? "";

    if (last === ")" && spare > 0) {
      spare -= 1;
    } else if (!".,;:!?".includes(last)) {
      break;
    }

    end -= 1;
  }

  return found.slice(0, end);
};

/**
 * The web addresses written in `text`: in a sentence, in a markdown link, between angle brackets or quotes. One that
 * `WebUrl` refuses isn't among them.
 */
export const urlsIn = (text: string): ReadonlyArray<WebUrl> =>
  (text.match(/https?:\/\/[^\s<>"'`\]]+/gi) ?? []).map((found) => trimmed(found)).filter(isWebUrl);

/** One search result, as the search service gave it. */
export const SearchHit = Schema.Struct({
  title: Schema.String,
  url: WebUrl,
  /** A short extract, at most 500 characters. */
  snippet: Schema.String,
  /** The page's date, when the service gives one, as it wrote it. */
  published: Schema.optionalKey(Schema.String),
});

export type SearchHit = typeof SearchHit.Type;

/** A page read whole, or up to the body cap. */
export const Page = Schema.Struct({
  /** Where it ended up, after redirects. */
  url: WebUrl,
  title: Schema.optionalKey(Schema.String),
  /** The media type without parameters, such as `text/html`. */
  mediaType: Schema.String,
  /** Markdown for HTML, the text itself otherwise. Uncut: the tool owns how much of it the model reads. */
  text: Schema.String,
  /** The page went on past what goodbots reads, so its end is missing. */
  bodyCut: Schema.Boolean,
});

export type Page = typeof Page.Type;

/** A search that gave no results because of the service, not the query. The agent reads `detail`. */
export class SearchFailed extends Schema.TaggedError<
  SearchFailed,
  { readonly brand: unique symbol }
>()("SearchFailed", {
  reason: Schema.Literals(["limited", "refused", "unavailable"]),
  /** One sentence: what happened, and what to do. */
  detail: Schema.String,
}) {}

/** Why a page couldn't be read: everything the outside can cause is a reason here, never a defect. */
export class FetchFailed extends Schema.TaggedError<
  FetchFailed,
  { readonly brand: unique symbol }
>()("FetchFailed", {
  /** The address asked for, not the one a redirect led to. */
  url: Schema.String,
  /** Where the page redirects, when goodbots stopped there: on a site the thread doesn't trust. */
  to: Schema.optionalKey(Schema.String),
  reason: Schema.Literals([
    "blocked",
    "secret",
    "redirects",
    "timeout",
    "unreachable",
    "status",
    "type",
    "empty",
  ]),
  /** One sentence for the model: what happened and what to do. */
  detail: Schema.String,
}) {}
