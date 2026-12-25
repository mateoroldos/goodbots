import { Schema } from "effect";

/** Why goodbots can't sign you in to a service. */
export const NoSignIn = Schema.TaggedUnion({
  /** The host didn't answer, so trying again may do. */
  NoAnswer: { host: Schema.String },
  /** What the service says of signing in isn't what goodbots needs: `it doesn't say who signs you in`. */
  Unsuitable: { what: Schema.String },
  /** It lets no app register itself: it wants a client or a token you made there. */
  NeedsClient: {},
  /** You said no there. */
  Declined: {},
  /** goodbots waits for no such answer: it came late, twice, from another browser, or after a restart. */
  NotWaiting: {},
});

export type NoSignIn = typeof NoSignIn.Type;

export class SignInRefused extends Schema.TaggedError<SignInRefused>()(
  "SignInRefused",
  { why: NoSignIn },
  { httpApiStatus: 409 },
) {}
