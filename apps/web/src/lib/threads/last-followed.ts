import { followInstall } from "#lib/threads/threads.remote.ts";

/**
 * What the tab follows of the install. While goodbots can't be reached, what it followed last: an `await` of the query
 * itself fails once a proxy answers in goodbots' place, and takes the page with it.
 */
export const lastFollowed = async () => followInstall().current ?? (await followInstall());
