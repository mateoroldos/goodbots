import { Schema } from "effect";
import { PrefixedId } from "./id.ts";
import { Origins } from "./origin.ts";
import { ProjectId } from "./project-id.ts";
import { Line } from "./text.ts";
import { TurnId } from "./turn.ts";
import { WebUrl } from "./web.ts";

export const LinkId = PrefixedId("lnk", "LinkId");

export type LinkId = typeof LinkId.Type;

export const LinkTitle = Line.check(Schema.isMaxLength(200));

/** A page on a project's Board, for you to open: goodbots never reads it by itself. */
export const Link = Schema.Struct({
  id: LinkId,
  projectId: ProjectId,
  title: LinkTitle,
  url: WebUrl,
  /** The outside text that may be behind it. */
  origins: Schema.optionalKey(Origins),
  /** The turn whose agent added or removed it last. Absent once someone else does, or when that turn took back what it added. */
  changedIn: Schema.optionalKey(TurnId),
  createdAt: Schema.DateTimeUtcFromString,
  /** It is off the Board, and can be brought back. */
  removedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
});

export type Link = typeof Link.Type;

/** What was done to a link. */
export const LinkChange = Schema.Literals(["added", "removed", "broughtBack"]);

export type LinkChange = typeof LinkChange.Type;

export class LinkNotFound extends Schema.TaggedError<
  LinkNotFound,
  { readonly brand: unique symbol }
>()("LinkNotFound", { linkId: LinkId }, { httpApiStatus: 404 }) {}
