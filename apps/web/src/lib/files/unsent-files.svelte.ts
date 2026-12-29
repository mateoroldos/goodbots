import { maxFileBytes, maxFiles } from "@goodbots/domain/file";
import { Match } from "effect";
import { attempt } from "#lib/attempt.ts";
import { addFile } from "#lib/files/files.remote.ts";
import { whyNotAdded } from "#lib/files/why-not-added.ts";

/** A file of a message you are writing. It has its id once goodbots took it. */
interface UnsentFile {
  readonly key: string;
  readonly name: string;
  readonly id: string | undefined;
  readonly isPicture: boolean;
  readonly note?: string | undefined;
}

/** Has goodbots read and keep one file. */
type Keep = (given: Parameters<typeof addFile>[0]) => Promise<Awaited<ReturnType<typeof addFile>>>;

/** One line for all that have no room, however many you picked. */
const tooMany = (files: ReadonlyArray<File>) => {
  const [first] = files;

  if (first === undefined) {
    return [];
  }

  const which = files.length === 1 ? `${first.name} wasn’t` : `${files.length} files weren’t`;

  return [`${which} added: a message holds ${maxFiles} files at most.`];
};

/** The files of a message you are writing. Each goes to goodbots as you add it, so you know before you send. */
export class UnsentFiles {
  all = $state.raw<ReadonlyArray<UnsentFile>>([]);
  /** Why files you just added weren't. */
  refused = $state.raw<ReadonlyArray<string>>([]);

  readonly isAdding = $derived(this.all.some(({ id }) => id === undefined));

  readonly #keep: Keep;

  constructor(keep: Keep = addFile) {
    this.#keep = keep;
  }

  /** Adds `files` to a message for `agentId`. */
  async add(files: ReadonlyArray<File>, agentId?: string) {
    const room = maxFiles - this.all.length;
    const added = files.slice(0, room).map((file) => ({ key: crypto.randomUUID(), file }));

    this.refused = tooMany(files.slice(room));

    this.all = [
      ...this.all,
      ...added.map(({ key, file: { name } }) => ({ key, name, id: undefined, isPicture: false })),
    ];

    // One at a time: ten large ones at once would fill the server's memory.
    for (const { key, file } of added) {
      await this.#send(key, file, agentId);
    }
  }

  takeOff(key: string) {
    this.all = this.all.filter((file) => file.key !== key);
  }

  async #send(key: string, file: File, agentId: string | undefined) {
    // Taken off while it waited.
    if (!this.all.some((one) => one.key === key)) {
      return;
    }

    if (file.size > maxFileBytes) {
      this.#refuse(key, whyNotAdded(file.name, "big"));

      return;
    }

    const failure = await attempt(async () => {
      Match.valueTags(await this.#keep({ file, agentId }), {
        Added: ({ id, isPicture, note }) => {
          this.all = this.all.map((one) =>
            one.key === key ? { ...one, id, isPicture, note } : one,
          );
        },
        Refused: ({ why }) => this.#refuse(key, why),
      });
    }, "Add it again");

    if (failure !== undefined) {
      this.#refuse(key, `${file.name} wasn’t added. ${failure}`);
    }
  }

  #refuse(key: string, why: string) {
    this.takeOff(key);
    this.refused = [...this.refused, why];
  }
}
