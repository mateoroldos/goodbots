import { Schema } from "effect";

/** What came of a message you sent. Your message is kept either way. */
export const Sent = Schema.TaggedUnion({
  Answered: {},
  Unanswered: { problem: Schema.String },
  /** You stopped it, or goodbots is stopping. */
  Stopped: {},
});

export type Sent = typeof Sent.Type;
