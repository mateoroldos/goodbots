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
