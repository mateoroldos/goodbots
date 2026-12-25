import { Option, Schema } from "effect";

/** A sign-in that ended in the tab its service sent back, for the tab it began in to say so. */
const Failed = Schema.Struct({
  state: Schema.String,
  why: Schema.String,
  /** Whether you said no there, which is no fault. */
  isDeclined: Schema.Boolean,
});

type Failed = typeof Failed.Type;

const channel = "goodbots-sign-in";

/** The `state` a sign-in's `address` carries, there and back: each sign-in has its own. */
export const stateIn = (address: string) => URL.parse(address)?.searchParams.get("state") ?? "";

/** Tells the other tabs of this browser. */
export const tellFailed = (failed: Failed) => {
  const tabs = new BroadcastChannel(channel);

  tabs.postMessage(failed);
  tabs.close();
};

/** Runs `then` for each sign-in another tab says failed, until you call what it gives. */
export const onFailedSignIn = (then: (failed: Failed) => void) => {
  const tabs = new BroadcastChannel(channel);

  tabs.addEventListener("message", ({ data }) => {
    Option.map(Schema.decodeUnknownOption(Failed)(data), then);
  });

  return () => tabs.close();
};
