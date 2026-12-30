import type { Actor } from "@goodbots/domain/activity";
import { ActivityId } from "@goodbots/domain/activity";
import type { LinkNotFound } from "@goodbots/domain/link";
import { Link, LinkId } from "@goodbots/domain/link";
import type { ProjectId, ProjectNotFound } from "@goodbots/domain/project";
import type { TurnId } from "@goodbots/domain/turn";
import { Context, DateTime, Effect, Layer, Option, Struct } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ProjectStore } from "./project-store.ts";

/**
 * The links on a project's Board. Each change is recorded as the activity of its `actor`, and one an agent makes names
 * its `turnId`, for the turn to show.
 */
export interface Interface {
  /** Those removed too, oldest first. */
  readonly list: (projectId: ProjectId) => Effect.Effect<ReadonlyArray<Link>>;
  readonly add: (
    input: Pick<Link, "projectId" | "title" | "url" | "origins">,
    actor: Actor,
    turnId?: TurnId,
  ) => Effect.Effect<Link, ProjectNotFound>;
  /** Takes it off the Board. One that is off already stays as it is. */
  readonly remove: (
    linkId: LinkId,
    actor: Actor,
    turnId?: TurnId,
  ) => Effect.Effect<Link, LinkNotFound>;
  /** Puts a removed one back where it was. One that is there already stays as it is. */
  readonly bringBack: (linkId: LinkId, actor: Actor) => Effect.Effect<Link, LinkNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Links") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ProjectStore.Service;
    const random = yield* SecureRandom;

    const attributed = Effect.fnUntraced(function* (actor: Actor) {
      return { activityId: ActivityId.fromUuid(yield* random.uuidV7()), actor };
    });

    const add = Effect.fn("Links.add")(function* (
      input: Pick<Link, "projectId" | "title" | "url" | "origins">,
      actor: Actor,
      turnId?: TurnId,
    ) {
      const link = Link.make({
        ...input,
        id: LinkId.fromUuid(yield* random.uuidV7()),
        createdAt: yield* DateTime.now,
        ...(turnId !== undefined && { changedIn: turnId }),
      });

      yield* store.addLink(link, yield* attributed(actor));

      return link;
    });

    const remove = Effect.fn("Links.remove")(function* (
      linkId: LinkId,
      actor: Actor,
      turnId?: TurnId,
    ) {
      const removedAt = yield* DateTime.now;

      return yield* store.changeLink(
        linkId,
        (held) =>
          held.removedAt !== undefined
            ? Option.none()
            : Option.some({
                to: {
                  ...Struct.omit(held, ["changedIn"]),
                  removedAt,
                  // One the same turn added is as if it never was.
                  ...(turnId !== undefined && held.changedIn !== turnId && { changedIn: turnId }),
                },
                change: "removed",
              }),
        yield* attributed(actor),
      );
    });

    const bringBack = Effect.fn("Links.bringBack")(function* (linkId: LinkId, actor: Actor) {
      return yield* store.changeLink(
        linkId,
        (held) =>
          held.removedAt === undefined
            ? Option.none()
            : Option.some({
                to: Struct.omit(held, ["changedIn", "removedAt"]),
                change: "broughtBack",
              }),
        yield* attributed(actor),
      );
    });

    return Service.of({ list: store.links, add, remove, bringBack });
  }),
);

export * as Links from "./links.ts";
