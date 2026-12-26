import { ModelCheck } from "@goodbots/core/model-check";
import type { Connected, NotAnswered } from "@goodbots/core/providers";
import { Providers } from "@goodbots/core/providers";
import { Settings } from "@goodbots/core/settings";
import { Actor } from "@goodbots/domain/activity";
import {
  KeyedProvider,
  KeyStanding,
  ownerOf,
  Provider,
  ProviderKey,
} from "@goodbots/domain/provider";
import { invalid } from "@sveltejs/kit";
import { Array, Effect, Match, Option, Predicate, Redacted, Result, Schema } from "effect";
import { command, form, query } from "$app/server";
import { answering, providerName } from "#lib/models/provider-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

const you = Actor.cases.You.make({});

/** What came of a check, for you. */
const Outcome = Schema.TaggedUnion({
  Answered: { who: Schema.String, said: Schema.String },
  /** A provider you connected answered. */
  Connected: {
    provider: Provider,
    who: Schema.String,
    said: Schema.String,
    /** Whether your agents think with it now. */
    isChosen: Schema.Boolean,
    /** Why `goodbots.yaml` doesn't name it, though it should. */
    refused: Schema.optionalKey(Schema.String),
  },
  /** What happened, what to do, and the provider's words when they help. */
  Unanswered: {
    what: Schema.String,
    todo: Schema.String,
    said: Schema.optionalKey(Schema.String),
  },
});

const { Answered, Unanswered } = Outcome.cases;

const whyNot = (
  { model, reason, detail }: typeof ModelCheck.Answer.cases.Failed.Type,
  who = answering(model),
) => {
  const said = detail === undefined ? {} : { said: `${who} said: ${readable(detail)}` };

  return Match.value(reason).pipe(
    Match.when("signedOut", () =>
      Unanswered.make({
        what: `${who} refused the key or the sign-in.`,
        todo: "Paste another key, or sign in again.",
      }),
    ),
    Match.when("limited", () =>
      Unanswered.make({
        what: `${who} is limiting you for now.`,
        todo: "Wait, or fix what it says below, then try again.",
        ...said,
      }),
    ),
    Match.when("unreachable", () =>
      Unanswered.make({
        what: `${who} is down, unreachable, or took over 30 seconds.`,
        todo: "Try again in a moment.",
      }),
    ),
    Match.when("emptyReply", () =>
      Unanswered.make({ what: `${who} answered with nothing.`, todo: "Try again." }),
    ),
    Match.when("refused", () =>
      Unanswered.make({
        what: `${who} couldn't answer.`,
        todo: "Fix what it says below, then try again.",
        ...said,
      }),
    ),
    Match.orElse(() =>
      Unanswered.make({
        what: `goodbots can't ask ${model}.`,
        todo: "The server log says why.",
      }),
    ),
  );
};

const notSetUp = Unanswered.make({
  what: "goodbots found no key or sign-in, so it sent nothing.",
  todo: "Set it up first, then try again.",
});

const outcomeOf = ModelCheck.Answer.match({
  Answered: ({ model, said }) => Answered.make({ who: answering(model), said: readable(said) }),
  NotSetUp: () => notSetUp,
  Failed: (failed) => whyNot(failed),
});

/**
 * The model agents think with: who answers, whether it is set up and you chose it, and what the last check in this run
 * of goodbots found, if there was one.
 */
export const installModel = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const settings = yield* Settings.Service;
      const check = yield* ModelCheck.Service;

      const { model, isModelOpen } = yield* settings.current;
      const setUp = yield* check.setUp;
      const last = yield* check.last;

      const name = Option.getOrElse(setUp, () => model[0]);
      const isSetUp = Option.isSome(setUp);

      return {
        isSetUp,
        name: answering(name),
        isChosen: !isModelOpen,
        /** Who gets a key for OpenAI. */
        openAi: yield* nameOf("openai"),
        check: Option.getOrUndefined(Option.map(last, outcomeOf)),
      };
    }),
  ),
);

/** What you call who answers as `provider`: the server of your own, when `OPENAI_BASE_URL` names one. */
const nameOf = (provider: Provider) =>
  Effect.map(
    Providers.Service.use(({ ownServer }) => ownServer),
    (own) =>
      Option.getOrElse(
        Option.filter(own, () => provider === "openai"),
        () => providerName(provider),
      ),
  );

/** The providers goodbots can ask, or that `goodbots.yaml` names, and how each stands. */
export const listProviders = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const { isModelOpen } = yield* Settings.Service.use((settings) => settings.current);
      const all = yield* Providers.Service.use((providers) => providers.list);
      const openAi = yield* nameOf("openai");

      return Array.filterMap(all, ({ provider, key, isSetUp, model, isChosen }) =>
        isSetUp || (isChosen && !isModelOpen)
          ? Result.succeed({
              provider,
              name: provider === "openai" ? openAi : providerName(provider),
              model,
              isSetUp,
              isChosen,
              /** Whether goodbots holds its key, so you can delete it here. */
              hasSavedKey: Option.exists(key, KeyStanding.guards.Saved),
              access: Option.match(key, {
                onNone: () => (isSetUp ? "Signed in" : "Not signed in"),
                onSome: KeyStanding.match({
                  Saved: ({ ending }) => `Key ending in ${ending}`,
                  InEnvironment: ({ name }) => `Key from ${name}, set where goodbots starts`,
                  Missing: () => (isSetUp ? "Needs no key" : "No key"),
                }),
              }),
            })
          : Result.failVoid,
      );
    }),
  ),
);

/** Deletes a provider's saved key. */
export const removeKey = command(Schema.toStandardSchemaV1(KeyedProvider), (provider) =>
  CoreRuntime.run(Providers.Service.use((providers) => providers.removeKey(provider, you))).then(
    () => Promise.all([installModel().refresh(), listProviders().refresh()]),
  ),
);

/** Sends the model one short message, and answers what came of it. */
export const checkModel = form(async () => {
  const outcome = await CoreRuntime.run(
    Effect.map(
      ModelCheck.Service.use((check) => check.ask),
      outcomeOf,
    ),
  );

  await installModel().refresh();

  return outcome;
});

/** What came of connecting `provider`, for you. */
const connected = (provider: Provider, who: string, { said, isChosen, refused }: Connected) =>
  Outcome.cases.Connected.make({
    provider,
    who,
    said: readable(said),
    isChosen,
    ...Option.match(refused, { onNone: () => ({}), onSome: (refused) => ({ refused }) }),
  });

const notConnected = (provider: Provider, who: string, { answer }: NotAnswered) => {
  if (!Predicate.isTagged(answer, "Failed")) {
    return provider === "chatgpt"
      ? Unanswered.make({
          what: "goodbots found no ChatGPT sign-in.",
          todo: "Run the command where goodbots runs first, then try again.",
        })
      : notSetUp;
  }

  return answer.reason === "signedOut" && provider !== "chatgpt"
    ? Unanswered.make({
        what: `${who} refused this key.`,
        todo: "Copy it again, or make another one.",
      })
    : whyNot(answer, who);
};

/** Has `act` connect `provider`, and says what came of it. */
const connecting = <E>(
  provider: Provider,
  act: (providers: Providers.Interface) => Effect.Effect<Connected, NotAnswered | E>,
) =>
  Effect.gen(function* () {
    const who = yield* nameOf(provider);
    const outcome = yield* Effect.result(Providers.Service.use(act));

    if (Result.isSuccess(outcome)) {
      return connected(provider, who, outcome.success);
    }

    return Schema.is(Providers.NotAnswered)(outcome.failure)
      ? notConnected(provider, who, outcome.failure)
      : yield* Effect.fail(outcome.failure);
  });

/** Takes a provider's key, whose it is by how it starts, and saves it once the provider answered with it. */
export const connectKey = form(
  // The underscore keeps it out of a page Kit sends back.
  Schema.toStandardSchemaV1(
    Schema.Struct({
      _key: ProviderKey.annotate({
        message: "That isn’t a whole key. Copy it again, with nothing before or after it.",
      }),
    }),
  ),
  async ({ _key: key }, issue) => {
    const provider = ownerOf(key);

    if (provider === undefined) {
      return invalid(
        issue._key(
          "goodbots can’t tell whose key this is. It takes one from Anthropic, OpenAI or OpenRouter.",
        ),
      );
    }

    const outcome = await CoreRuntime.run(
      connecting(provider, (providers) => providers.connect(provider, Redacted.make(key), you)),
      ({ name }) =>
        invalid(
          issue._key(
            `${name} is set where goodbots starts, and wins over this one. Change it there, then restart goodbots.`,
          ),
        ),
    );

    await Promise.all([installModel().refresh(), listProviders().refresh()]);

    return outcome;
  },
);

/** Has your agents think with a provider's model, once it answered. */
export const chooseProvider = form(
  Schema.toStandardSchemaV1(Schema.Struct({ provider: Provider })),
  async ({ provider }) => {
    const outcome = await CoreRuntime.run(
      connecting(provider, (providers) => providers.choose(provider, you)),
      ({ reason }) => invalid(reason),
    );

    await Promise.all([installModel().refresh(), listProviders().refresh()]);

    return outcome;
  },
);
