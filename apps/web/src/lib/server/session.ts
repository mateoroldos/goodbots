import type { Cookies } from "@sveltejs/kit";
import { GOODBOTS_HTTP_ORIGIN } from "$app/env/private";
import { Option, Redacted } from "effect";

const { protocol, port } = new URL(GOODBOTS_HTTP_ORIGIN);

const isSecure = protocol === "https:";

/**
 * A cookie goes to every port of its host, so on plain http the name tells two goodbots of one computer apart. On https
 * the prefix makes the browser refuse one that another site of the same domain set.
 */
const name = isSecure ? "__Host-goodbots" : `goodbots-${port}`;

const options = {
  path: "/",
  httpOnly: true,
  // Not `strict`: a service you sign in to sends you back from its own site, and you are still signed in here.
  sameSite: "lax",
  secure: isSecure,
} as const;

/** What the browser shows to say which device it is, if it shows something. */
export const read = (cookies: Cookies) =>
  Option.map(Option.fromUndefinedOr(cookies.get(name)), (token) => Redacted.make(token));

/** Has the browser keep `token`. goodbots decides when it ends; 90 days on, it has for certain. */
export const save = (cookies: Cookies, token: Redacted.Redacted) =>
  cookies.set(name, Redacted.value(token), { ...options, maxAge: 90 * 24 * 60 * 60 });

/** Has the browser forget its token. */
export const end = (cookies: Cookies) => cookies.delete(name, options);

export * as Session from "./session.ts";
