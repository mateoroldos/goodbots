import { Schema } from "effect";

/** Trimmed and not empty: what every title, name and status must be. */
export const Text = Schema.String.check(Schema.isTrimmed(), Schema.isNonEmpty());
