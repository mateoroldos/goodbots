import { Schema } from "effect";

/** What you wrote, without the spaces and line breaks around it. */
export const Written = Schema.Trim.check(Schema.isNonEmpty({ message: "Write a message." }));
