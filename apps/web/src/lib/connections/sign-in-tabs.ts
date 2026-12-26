import { Option, Schema } from "effect";

/** What the tab a service sent back says of its sign-in, for the tab it began in. */
const News = Schema.TaggedUnion({
  /** goodbots got the service's answer, and asks it for access. */
  Finishing: { state: Schema.String },
  Failed: {
    state: Schema.String,
    why: Schema.String,
    /** Whether you said no there, which is no fault. */
    isDeclined: Schema.Boolean,
  },
});

type News = typeof News.Type;

const channel = "goodbots-sign-in";

/** The `state` a sign-in's `address` carries, there and back: each sign-in has its own. */
export const stateIn = (address: string) => URL.parse(address)?.searchParams.get("state") ?? "";

const tell = (news: News) => {
  const tabs = new BroadcastChannel(channel);

  tabs.postMessage(news);
  tabs.close();
};

/** Tells the other tabs of this browser. */
export const tellFinishing = (state: string) => tell(News.cases.Finishing.make({ state }));

export const tellFailed = (failed: Omit<typeof News.cases.Failed.Type, "_tag">) =>
  tell(News.cases.Failed.make(failed));

/** Runs `then` for what another tab says of a sign-in, until you call what it gives. */
export const onNews = (then: (news: News) => void) => {
  const tabs = new BroadcastChannel(channel);

  tabs.addEventListener("message", ({ data }) => {
    Option.map(Schema.decodeUnknownOption(News)(data), then);
  });

  return () => tabs.close();
};
