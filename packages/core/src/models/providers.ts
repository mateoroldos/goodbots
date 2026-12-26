import type { Actor } from "@goodbots/domain/activity";
import { Action, Activity, ActivityId } from "@goodbots/domain/activity";
import {
  KeyedProvider,
  KeyInEnvironment,
  KeyStanding,
  Provider,
  usualModels,
} from "@goodbots/domain/provider";
import type { SaveRefused } from "@goodbots/domain/version";
import type { Redacted } from "effect";
import {
  Array,
  Context,
  DateTime,
  Effect,
  Layer,
  Option,
  Predicate,
  Schema,
  Semaphore,
  String,
} from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { Settings } from "../settings/settings.ts";
import { History } from "../versions/history.ts";
import { ModelCheck } from "./model-check.ts";
import { Models } from "./models.ts";
import { ProviderKeys } from "./provider-keys.ts";

/** How a provider stands. */
export interface Standing {
  readonly provider: Provider;
  /** None for one you sign in to. */
  readonly key: Option.Option<KeyStanding>;
  /** Whether goodbots has what it asks for: a key, a sign-in, or a server of yours that asks for none. */
  readonly isSetUp: boolean;
  /** The model goodbots takes from it: the one `goodbots.yaml` names, else the usual one. */
  readonly model: string;
  /** Whether agents think with it when their file names no model. */
  readonly isChosen: boolean;
}

/** A provider's model that answered. */
export interface Connected {
  readonly model: string;
  readonly said: string;
  /** Whether your agents think with it from now on, or already did. */
  readonly isChosen: boolean;
  /** Why `goodbots.yaml` doesn't name it, though it should. */
  readonly refused: Option.Option<string>;
}

/** The provider's model gave no answer, so nothing was changed. */
export class NotAnswered extends Schema.TaggedError<
  NotAnswered,
  { readonly brand: unique symbol }
>()("Providers.NotAnswered", {
  answer: Schema.Union([ModelCheck.Answer.cases.NotSetUp, ModelCheck.Answer.cases.Failed]),
}) {}

/** The providers of the models agents think with. */
export interface Interface {
  readonly list: Effect.Effect<ReadonlyArray<Standing>>;
  /**
   * Has the provider answer with `key`, then saves it, recorded as `actor`'s activity. Your agents think with its model
   * from then on if you chose none and the one they have doesn't answer.
   */
  readonly connect: (
    provider: KeyedProvider,
    key: Redacted.Redacted,
    actor: Actor,
  ) => Effect.Effect<Connected, NotAnswered | KeyInEnvironment>;
  /** Has the provider answer with what goodbots has, then has your agents think with its model. */
  readonly choose: (
    provider: Provider,
    actor: Actor,
  ) => Effect.Effect<Connected, NotAnswered | SaveRefused>;
  /** Deletes the provider's saved key, recorded as `actor`'s activity. */
  readonly removeKey: (provider: KeyedProvider, actor: Actor) => Effect.Effect<void>;
  /** Who gets what is meant for `openai`, as `Models` says. */
  readonly ownServer: Models.Interface["ownServer"];
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Providers") {}

/** The model of `provider` among `names`, else its usual one. */
const modelOf = (provider: Provider, names: ReadonlyArray<string>) =>
  Option.getOrElse(
    Array.findFirst(names, String.startsWith(`${provider}/`)),
    () => usualModels[provider],
  );

const isKeyed = Schema.is(KeyedProvider);

const orFail = (answer: ModelCheck.Answer) =>
  Predicate.isTagged(answer, "Answered")
    ? Effect.succeed(answer)
    : Effect.fail(new NotAnswered({ answer }));

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const check = yield* ModelCheck.Service;
    const history = yield* History.Service;
    const keys = yield* ProviderKeys.Service;
    const log = yield* ActivityLog.Service;
    const models = yield* Models.Service;
    const random = yield* SecureRandom;
    const settings = yield* Settings.Service;

    /** What is saved and named goes together, one at a time. */
    const oneAtATime = Semaphore.withPermit(yield* Semaphore.make(1));

    const record = Effect.fnUntraced(function* (action: Action, actor: Actor) {
      yield* log.record(
        Activity.make({
          id: ActivityId.fromUuid(yield* random.uuidV7()),
          actor,
          action,
          createdAt: yield* DateTime.now,
        }),
      );
    });

    const connect = Effect.fn("Providers.connect")(function* (
      provider: KeyedProvider,
      key: Redacted.Redacted,
      actor: Actor,
    ) {
      const standing = yield* keys.standing(provider);

      if (KeyStanding.guards.InEnvironment(standing)) {
        return yield* new KeyInEnvironment({ name: standing.name });
      }

      const before = yield* settings.current;
      const model = modelOf(provider, before.model);
      const answer = yield* Effect.flatMap(check.askWith(model, key), orFail);

      // Asked rather than taken to work: its key may have been refused since.
      if (before.isModelOpen && Option.isNone(yield* check.last)) {
        yield* check.ask;
      }

      return yield* Effect.gen(function* () {
        yield* keys.save(provider, key);
        yield* record(Action.cases.ModelKeySaved.make({ provider }), actor);

        // Read again: you, or another tab, can have chosen one while the provider answered.
        const { model: names, isModelOpen } = yield* settings.current;
        const works = Option.exists(yield* check.last, Predicate.isTagged("Answered"));
        const isNamed = Array.contains(names, model);
        const isNeeded = isModelOpen && !isNamed && !works;

        const refused = isNeeded
          ? yield* history.chooseModel(model, actor).pipe(
              Effect.as(Option.none<string>()),
              Effect.catchTag("SaveRefused", ({ reason }) => Effect.succeed(Option.some(reason))),
            )
          : Option.none<string>();

        yield* check.remember(answer);

        return {
          model,
          said: answer.said,
          isChosen: isNamed || (isNeeded && Option.isNone(refused)),
          refused,
        };
      }).pipe(oneAtATime, Effect.uninterruptible);
    });

    const choose = Effect.fn("Providers.choose")(function* (provider: Provider, actor: Actor) {
      const { model: names } = yield* settings.current;
      const model = modelOf(provider, names);
      const answer = yield* Effect.flatMap(check.askOne(model), orFail);

      yield* Effect.gen(function* () {
        const { model: names } = yield* settings.current;

        if (!Array.contains(names, model)) {
          yield* history.chooseModel(model, actor);
        }

        yield* check.remember(answer);
      }).pipe(oneAtATime, Effect.uninterruptible);

      return { model, said: answer.said, isChosen: true, refused: Option.none() };
    });

    return Service.of({
      list: Effect.flatMap(settings.current, ({ model: names }) =>
        Effect.forEach(Provider.literals, (provider) => {
          const model = modelOf(provider, names);

          return Effect.all({
            provider: Effect.succeed(provider),
            key: isKeyed(provider) ? Effect.asSome(keys.standing(provider)) : Effect.succeedNone,
            isSetUp: models.isSetUp(model),
            model: Effect.succeed(model),
            isChosen: Effect.succeed(Array.contains(names, model)),
          });
        }),
      ),
      connect,
      choose,
      removeKey: Effect.fn("Providers.removeKey")(function* (provider, actor) {
        yield* keys.remove(provider);
        yield* record(Action.cases.ModelKeyRemoved.make({ provider }), actor);
      }, Effect.uninterruptible),
      ownServer: models.ownServer,
    });
  }),
);

export * as Providers from "./providers.ts";
