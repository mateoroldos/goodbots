import { Schema } from "effect";

/** Why goodbots can't sign you in to a service. */
export const NoSignIn = Schema.TaggedUnion({
  /** The host didn't answer, so trying again may do. */
  NoAnswer: { host: Schema.String },
  /** What the service says of signing in isn't what goodbots needs: `it doesn't say who signs you in`. */
  Unsuitable: { what: Schema.String },
});

export type NoSignIn = typeof NoSignIn.Type;

export class SignInRefused extends Schema.TaggedError<SignInRefused>()(
  "SignInRefused",
  { why: NoSignIn },
  { httpApiStatus: 409 },
) {}
