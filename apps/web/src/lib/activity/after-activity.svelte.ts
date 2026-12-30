import { settled, untrack } from "svelte";
import { followInstall } from "#lib/threads/threads.remote.ts";

/** A query, as far as reading it again goes. */
interface Read {
  readonly ready: boolean;
  readonly refresh: () => Promise<void>;
}

/** What the tab follows of the install: `run` is another after each restart, when the counts start over. */
interface Followed {
  readonly run: string;
  readonly activity: number;
  /** The agents' files that are broken. */
  readonly broken: ReadonlyArray<unknown>;
  /** How many times goodbots tried a connection. */
  readonly tries: number;
  /** How goodbots' bot in Telegram stands. */
  readonly bot: string;
  /** How many times the dates of schedules came to something. */
  readonly dates: number;
  /** The threads whose agent is at work. */
  readonly working: ReadonlyArray<string>;
}

const changes = ({ run, activity, broken }: Followed) =>
  `${run}/${activity}/${JSON.stringify(broken)}`;

/**
 * Reads `reads` again when `now` gives something else, and when the page turns to one it still has. Where `reads`
 * depends on what one of them holds, take that value through a `$derived` first: each read makes a new object, so a
 * field taken straight from it (`thread.hasFiles`) reads again without end.
 */
const after = (reads: () => ReadonlyArray<Read>, now: () => string | undefined) => {
  let seen = untrack(now);

  // Kit keeps a page's reads for a while after you leave it, without what changed since: one it still has is read
  // again, also when the page stays and its reads become another's, as from one project to the next.
  $effect.pre(() => {
    for (const read of reads()) {
      untrack(() => {
        if (read.ready) {
          // Once the page stands: rows that change while the browser takes over the server's page are lost.
          void settled().then(() => read.refresh());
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

/**
 * Keeps `reads` current: reads each again when `followed` shows a change with activity, made anywhere, by you in
 * another tab, by an agent, or over MCP, or an agent's file that broke or was fixed by hand. Call it before the page
 * reads them, so a change during them counts too. `followed` is the tab's one connection, which the layout opens and keeps.
 */
export const afterActivity = (
  reads: () => ReadonlyArray<Read>,
  followed: () => Followed | undefined = () => followInstall().current,
) =>
  after(reads, () => {
    const at = followed();

    return at && changes(at);
  });

/** `afterActivity` for what says how a connection stands: it changes each time goodbots tries one, too. */
export const afterTries = (
  reads: () => ReadonlyArray<Read>,
  followed: () => Followed | undefined = () => followInstall().current,
) =>
  after(reads, () => {
    const at = followed();

    return at && `${changes(at)}/${at.tries}`;
  });

/** `afterActivity` for what says how your chat in Telegram stands: it changes with its bot, too. */
export const afterBot = (
  reads: () => ReadonlyArray<Read>,
  followed: () => Followed | undefined = () => followInstall().current,
) =>
  after(reads, () => {
    const at = followed();

    return at && `${changes(at)}/${at.bot}`;
  });

/** `afterActivity` for what comes with a message you send: it changes as an agent goes to work, and as it stops, too. */
export const afterTurns = (
  reads: () => ReadonlyArray<Read>,
  followed: () => Followed | undefined = () => followInstall().current,
) =>
  after(reads, () => {
    const at = followed();

    return at && `${changes(at)}/${at.working.toSorted().join()}`;
  });

/** `afterActivity` for what says how schedules stand: a date that starts nothing, and a run that ends, have no activity. */
export const afterDates = (
  reads: () => ReadonlyArray<Read>,
  followed: () => Followed | undefined = () => followInstall().current,
) =>
  after(reads, () => {
    const at = followed();

    return at && `${changes(at)}/${at.dates}/${at.working.toSorted().join()}`;
  });
