import { Schema } from "effect";

/** Trimmed and not empty: what every title, name and status must be. */
export const Text = Schema.String.check(Schema.isTrimmed(), Schema.isNonEmpty());

/** A text on one line, so one item of a list never looks like two. */
export const Line = Text.check(Schema.isPattern(/^[^\n\r\u2028\u2029]*$/));
