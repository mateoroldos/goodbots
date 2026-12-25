import { Array } from "effect";

/** What some model servers read as their own control tokens when outside text writes them. */
const controlTokens =
  /<[|｜][^<>\s]{1,40}[|｜]>|\[\/?INST\]|<<\/?SYS>>|<\/?s>|<(?:start|end)_of_turn>/g;

/** `text` without control tokens, its lines as they are. */
export const withoutTokens = (text: string) => text.replaceAll(controlTokens, "[token removed]");

/**
 * `text` on one line, without control tokens or characters that hide or reorder text: text from outside, safe to set in
 * a result.
 */
export const plain = (text: string) =>
  withoutTokens(text.replaceAll(/\p{Cf}/gu, "").replaceAll(/\p{Cc}/gu, " "))
    .replaceAll(/\s+/g, " ")
    .trim();

/** `text` as a sentence of goodbots' own repeats it: what is between backticks there is a command goodbots gives you. */
export const repeated = (text: string) => plain(text).replaceAll("`", "'");

/** A frame's id, from random `bytes`. */
export const idOf = (bytes: Uint8Array) =>
  Array.join(
    Array.map([...bytes], (byte) => byte.toString(16).padStart(2, "0")),
    "",
  );

export * as OutsideText from "./outside-text.ts";
