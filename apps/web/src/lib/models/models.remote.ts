import { ModelCheck } from "@goodbots/core/model-check";
import { Settings } from "@goodbots/core/settings";
import { Effect, Match, Option, Schema } from "effect";
import { form, query } from "$app/server";
import { answering, waysFor } from "#lib/models/ways.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** What came of a check, for you. */
const Outcome = Schema.TaggedUnion({
  Answered: { who: Schema.String, said: Schema.String },
  /** What happened, what to do, and the provider's words when they help. */
  Unanswered: {
    what: Schema.String,
    todo: Schema.String,
    said: Schema.optionalKey(Schema.String),
  },
});

const { Answered, Unanswered } = Outcome.cases;

const whyNot = ({ model, reason, detail }: typeof ModelCheck.Answer.cases.Failed.Type) => {
  const who = answering(model);
  const said = detail === undefined ? {} : { said: `${who} said: ${readable(detail)}` };

  return Match.value(reason).pipe(
    Match.when("signedOut", () =>
      Unanswered.make({
        what: `${who} refused the key or the sign-in.`,
        todo: "Set it up again, then check again.",
      }),
    ),
    Match.when("limited", () =>
      Unanswered.make({
        what: `${who} is limiting you for now.`,
        todo: "Wait, or fix what it says below, then check again.",
        ...said,
      }),
    ),
    Match.when("unreachable", () =>
      Unanswered.make({
        what: `${who} is down, unreachable, or took over 30 seconds.`,
        todo: "Check again in a moment.",
      }),
    ),
    Match.when("emptyReply", () =>
      Unanswered.make({ what: `${who} answered with nothing.`, todo: "Check again." }),
    ),
    Match.when("refused", () =>
      Unanswered.make({
        what: `${who} couldn't answer.`,
        todo: "Fix what it says below, then check again.",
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

const outcomeOf = ModelCheck.Answer.match({
  Answered: ({ model, said }) => Answered.make({ who: answering(model), said: readable(said) }),
  NotSetUp: () =>
    Unanswered.make({
      what: "The check found no key or sign-in, so it sent nothing.",
      todo: "Follow the steps above first.",
    }),
  Failed: whyNot,
});

/**
 * The model agents think with: who answers, whether it is set up, the ways to set it up, and what the last check in
 * this run of goodbots found, if there was one.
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
        ways: waysFor(name, { isOpen: isModelOpen, isSetUp }),
        check: Option.getOrUndefined(Option.map(last, outcomeOf)),
      };
    }),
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
