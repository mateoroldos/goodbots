import { untrack } from "svelte";
import { followInstall } from "#lib/threads/threads.remote.ts";

/** A query, as far as reading it again goes. */
interface Read {
  readonly ready: boolean;
  readonly refresh: () => Promise<void>;
}

/** What of the install it follows. */
interface Followed {
  readonly run: string;
  readonly activity: number;
  readonly broken: ReadonlyArray<unknown>;
}

/**
 * Keeps `reads` current: reads each again when `followed` shows a change with activity, made anywhere, by you in
 * another tab, by an agent, or over MCP, or an agent's file that broke or was fixed by hand. Call it before the page
 * reads them, so a change during them counts too. After a restart the count starts over in a new run, so a different
 * run counts as a change too. `followed` is the tab's one connection, which the layout opens and keeps.
 */
export const afterActivity = (
  reads: () => ReadonlyArray<Read>,
  followed: () => Followed | undefined = () => followInstall().current,
) => {
  const now = () => {
    const at = followed();

    return at && `${at.run}/${at.activity}/${JSON.stringify(at.broken)}`;
  };

  let seen = untrack(now);

  // Kit keeps a page's reads for a while after you leave it, without what changed since: one it still has is read
  // again, also when the page stays and its reads become another's, as from one project to the next.
  $effect.pre(() => {
    for (const read of reads()) {
      untrack(() => {
        if (read.ready) {
          void read.refresh();
        }
      });
    }
  });

  $effect(() => {
    const latest = now();

    if (latest !== seen) {
      seen = latest;

      for (const read of reads()) {
        void read.refresh();
      }
    }
  });
};
