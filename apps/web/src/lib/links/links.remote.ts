import { error, invalid } from "@sveltejs/kit";
import { command, form, query } from "$app/server";
import { Links } from "@goodbots/core/links";
import { Actor } from "@goodbots/domain/activity";
import type { Link } from "@goodbots/domain/link";
import { LinkId, LinkTitle } from "@goodbots/domain/link";
import { ProjectId } from "@goodbots/domain/project";
import { Array, Effect, Option, Schema } from "effect";
import { addressOf } from "#lib/links/address.ts";
import { brandOf } from "#lib/links/brand.ts";
import type { Brand } from "#lib/links/brand.ts";
import { boardOutside } from "#lib/outside/outside-view.ts";
import type { OutsideView } from "#lib/outside/outside-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";

/** A link on a project's Board, as a page shows it. */
export interface LinkView {
  readonly id: LinkId;
  readonly title: string;
  readonly url: string;
  /** The site it opens. */
  readonly host: string;
  /** The service it opens, when it is one you know by its logo. */
  readonly brand: Brand | undefined;
  /** The outside text that may be behind it. */
  readonly outside: OutsideView | undefined;
  /** It is off the Board, and can be brought back. */
  readonly isRemoved: boolean;
  /** The turn whose agent added or removed it, unless anyone did since. */
  readonly changedIn: string | undefined;
}

const you = Actor.cases.You.make({});

const viewOf = ({ id, title, url, origins, removedAt, changedIn }: Link): LinkView => ({
  id,
  title: readable(title),
  url,
  host: new URL(url).host,
  brand: brandOf(url),
  outside: origins && boardOutside(origins),
  isRemoved: removedAt !== undefined,
  changedIn,
});

/** A project's links, those removed too, oldest first. */
export const listLinks = query(Schema.toStandardSchemaV1(ProjectId), (projectId) =>
  CoreRuntime.run(
    Links.Service.use((links) => links.list(projectId)).pipe(Effect.map(Array.map(viewOf))),
  ),
);

/** Puts a link of yours on a project's Board. Without a name, its site is its name. */
export const addLink = form(
  Schema.toStandardSchemaV1(
    Schema.Struct({ projectId: ProjectId, url: Schema.String, title: Schema.String }),
  ),
  ({ projectId, url: typed, title: named }, issue) => {
    const url = addressOf(typed);

    if (url === undefined) {
      invalid(issue.url("Write a web address, such as example.org/page."));
    }

    const title = Option.getOrUndefined(
      Schema.decodeOption(LinkTitle)(named.trim() || new URL(url).host),
    );

    if (title === undefined) {
      invalid(issue.title("Write a name of at most 200 characters."));
    }

    return CoreRuntime.run(
      Links.Service.use((links) => links.add({ projectId, title, url }, you)),
      () => error(404, "This project doesn't exist."),
    ).then(() => listLinks(projectId).refresh());
  },
);

const refreshed = ({ projectId }: Link) => listLinks(projectId).refresh();

const gone = () => error(404, "This link doesn't exist.");

/** Takes a link off its Board, as you. */
export const removeLink = command(Schema.toStandardSchemaV1(LinkId), (linkId) =>
  CoreRuntime.run(
    Links.Service.use((links) => links.remove(linkId, you)),
    gone,
  ).then(refreshed),
);

/** Puts a removed link back on its Board, as you. */
export const bringBackLink = command(Schema.toStandardSchemaV1(LinkId), (linkId) =>
  CoreRuntime.run(
    Links.Service.use((links) => links.bringBack(linkId, you)),
    gone,
  ).then(refreshed),
);
