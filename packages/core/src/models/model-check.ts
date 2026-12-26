import { TurnFailure } from "@goodbots/domain/turn";
import type { Redacted } from "effect";
import { Array, Context, Effect, Layer, Option, Predicate, Ref, Schema } from "effect";
import { AiError, LanguageModel, Prompt } from "effect/ai";
import { Settings } from "../settings/settings.ts";
import { Failures } from "../threads/failures.ts";
import { Title } from "../threads/title.ts";
import { SecretText } from "../tools/secret-text.ts";
import { Models } from "./models.ts";

/** How the install's models took the message. */
export const Answer = Schema.TaggedUnion({
  /** `model` answered, with `said`. */
  Answered: { model: Schema.String, said: Schema.String },
  /** None of the models has its key or sign-in, so nothing was sent. `model` is the first. */
  NotSetUp: { model: Schema.String },
  /** The last model tried, and why it failed, with its provider's words when it gave some. */
  Failed: {
    model: Schema.String,
    reason: TurnFailure,
    detail: Schema.optionalKey(Schema.String),
  },
});

export type Answer = typeof Answer.Type;

/** Whether the models an agent thinks with, when its file names none, can answer. */
export interface Interface {
  /** The first of them that has its key or sign-in; none when none has. Asks no provider. */
  readonly setUp: Effect.Effect<Option.Option<string>>;
  /** Sends one short message to the models that are set up, in order, until one answers. */
  readonly ask: Effect.Effect<Answer>;
  /** Sends the message to `model` alone, if it is set up. */
  readonly askOne: (model: string) => Effect.Effect<Answer>;
  /** Sends it to `model` with `key` in place of the one goodbots has. What the provider says never holds `key`. */
  readonly askWith: (model: string, key: Redacted.Redacted) => Effect.Effect<Answer>;
  /** Keeps `answer` as the `last`, when it is of a model your agents think with. */
  readonly remember: (answer: Answer) => Effect.Effect<void>;
  /** What the last `ask` of this run found, or what was remembered since, while it still holds: none once the models set up are others. */
  readonly last: Effect.Effect<Option.Option<Answer>>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ModelCheck") {}

const message = Prompt.make([
  { role: "system", content: "Reply with one word." },
  { role: "user", content: "Say hello." },
]);

const failed = (model: string, reason: TurnFailure, detail?: string) =>
  Answer.cases.Failed.make({ model, reason, ...(detail !== undefined && { detail }) });

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const settings = yield* Settings.Service;
    const models = yield* Models.Service;
    const latest = yield* Ref.make(Option.none<Answer>());

    const setUp = Effect.flatMap(settings.current, ({ model }) =>
      Effect.map(Effect.filter(model, models.isSetUp), (ready) => ({ first: model[0], ready })),
    );

    const answerOf = (model: string, layer: ReturnType<typeof models.withKey>) =>
      LanguageModel.streamText({ prompt: message }).pipe(
        Title.written,
        Effect.provide(layer),
        Effect.timeoutOption("30 seconds"),
        Effect.map(
          Option.match({
            onNone: () => failed(model, "unreachable"),
            onSome: (text) => {
              const said = text.trim();

              return said === ""
                ? failed(model, "emptyReply")
                : Answer.cases.Answered.make({ model, said });
            },
          }),
        ),
        Effect.catch((error) =>
          Effect.succeed(
            AiError.isAiError(error)
              ? failed(model, Failures.providerFailure(error.reason), error.reason.message)
              : failed(model, "modelUnknown"),
          ),
        ),
      );

    const saved = (model: string) => answerOf(model, Array.headNonEmpty(models.chain([model])));

    const ask = Effect.fn("ModelCheck.ask")(function* () {
      const { first, ready } = yield* setUp;
      let answer: Answer = Answer.cases.NotSetUp.make({ model: first });

      for (const model of ready) {
        answer = yield* saved(model);

        if (Predicate.isTagged(answer, "Answered")) {
          return answer;
        }

        yield* Effect.logWarning("A model didn't answer the check.").pipe(
          Effect.annotateLogs(answer),
        );
      }

      return answer;
    });

    return Service.of({
      setUp: Effect.map(setUp, ({ ready }) => Array.head(ready)),
      ask: Effect.tap(ask(), (answer) => Ref.set(latest, Option.some(answer))),
      askOne: Effect.fn("ModelCheck.askOne")(function* (model) {
        return (yield* models.isSetUp(model))
          ? yield* saved(model)
          : Answer.cases.NotSetUp.make({ model });
      }),
      askWith: Effect.fn("ModelCheck.askWith")(function* (model, key) {
        const answer = yield* answerOf(model, models.withKey(model, key));

        return Predicate.isTagged(answer, "Failed") && answer.detail !== undefined
          ? { ...answer, detail: SecretText.hidden(answer.detail, { key }, { isCut: false }) }
          : answer;
      }),
      remember: (answer) =>
        Effect.flatMap(settings.current, ({ model }) =>
          Array.contains(model, answer.model) ? Ref.set(latest, Option.some(answer)) : Effect.void,
        ),
      last: Effect.gen(function* () {
        const { first, ready } = yield* setUp;

        return Option.filter(yield* Ref.get(latest), (answer) =>
          Predicate.isTagged(answer, "NotSetUp")
            ? ready.length === 0 && answer.model === first
            : Array.contains(ready, answer.model),
        );
      }),
    });
  }),
);

export * as ModelCheck from "./model-check.ts";
