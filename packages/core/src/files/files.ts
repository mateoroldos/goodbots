import type { AgentId } from "@goodbots/domain/agent";
import { ActivityId, Actor } from "@goodbots/domain/activity";
import type { FileNotFound } from "@goodbots/domain/file";
import { FileContent, FileId, FileRefused, maxFileBytes, StoredFile } from "@goodbots/domain/file";
import type { ThreadId } from "@goodbots/domain/thread";
import { Context, DateTime, Effect, Layer, Option, Schedule } from "effect";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { Agents } from "../agents/agents.ts";
import { OutsideText } from "../tools/outside-text.ts";
import { FileReader } from "./file-reader.ts";
import { FileStore } from "./file-store.ts";
import { Models } from "../models/models.ts";
import { modelsOf } from "../models/models-of.ts";
import { Settings } from "../settings/settings.ts";
import { Transcripts } from "./transcripts.ts";

/** The files you give agents. */
export interface Interface {
  /**
   * Reads and keeps a file, for a message you send later. One you never send is deleted after a day. The provider of
   * the models `agentId` thinks with is the first to hear a recording.
   */
  readonly add: (
    name: string,
    bytes: Uint8Array,
    agentId?: AgentId,
  ) => Effect.Effect<StoredFile, FileRefused>;
  /** Keeps a recording you made for the agent, and gives what you say in it, for the text of your message. */
  readonly addVoiceNote: (
    bytes: Uint8Array,
    agentId: AgentId,
  ) => Effect.Effect<{ readonly file: StoredFile; readonly text: string }, FileRefused>;
  readonly get: (fileId: FileId) => Effect.Effect<StoredFile, FileNotFound>;
  /** The file as it came. */
  readonly original: (fileId: FileId) => Effect.Effect<Uint8Array, FileNotFound>;
  /** One of the pictures a model is shown, counted from 0. */
  readonly picture: (fileId: FileId, at: number) => Effect.Effect<Uint8Array, FileNotFound>;
  /** Every file you sent, in any thread, the last first, without the deleted. */
  readonly sent: Effect.Effect<ReadonlyArray<StoredFile>>;
  /** The files sent in `threadId`, the first first, without the deleted. */
  readonly sentIn: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<StoredFile>>;
  /**
   * Deletes a file and its text for good, recorded as your activity. Its thread keeps the file's name and what its
   * agent wrote about it.
   */
  readonly delete: (fileId: FileId) => Effect.Effect<void, FileNotFound>;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Files") {}

/** `name` on one line, cut to what a file's name holds: whoever made the file can have named it. */
const nameFrom = (name: string) =>
  OutsideText.plain(name)
    .slice(0, 200)
    // Half of a pair cut in two is no character, and no name could be read with it.
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim() || "File";

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* FileStore.Service;
    const reader = yield* FileReader.Service;
    const models = yield* Models.Service;
    const settings = yield* Settings.Service;
    const agents = yield* Agents.Service;
    const random = yield* SecureRandom;

    /** What is said in `recording`. An agent whose file is gone counts as one without models of its own. */
    const writtenOut = Effect.fnUntraced(function* (
      recording: FileReader.Recording,
      agentId: AgentId | undefined,
    ) {
      const install = yield* settings.current;

      const model =
        agentId === undefined
          ? install.model
          : yield* agents.get(agentId).pipe(
              Effect.map(({ agent }) => modelsOf(agent, install)),
              Effect.orElseSucceed(() => install.model),
            );

      return yield* Transcripts.write(models, { ...install, model }, recording);
    });

    const read = (
      bytes: Uint8Array,
      agentId: AgentId | undefined,
    ): Effect.Effect<FileReader.Read, FileRefused> =>
      Option.match(reader.recording(bytes), {
        onNone: () => reader.read(bytes),
        onSome: (recording) =>
          writtenOut(recording, agentId).pipe(
            Effect.map(({ text, by }) => ({
              content: FileContent.cases.Recording.make({ chars: text.length, by }),
              pictures: [],
              text,
            })),
          ),
      });

    const keep = Effect.fnUntraced(function* (
      name: string,
      bytes: Uint8Array,
      read: Effect.Effect<FileReader.Read, FileRefused>,
    ) {
      if (bytes.length === 0) {
        return yield* new FileRefused({ why: "empty" });
      }

      if (bytes.length > maxFileBytes) {
        return yield* new FileRefused({ why: "big" });
      }

      const { content, ...shown } = yield* read;

      const file = StoredFile.make({
        id: FileId.fromUuid(yield* random.uuidV7()),
        name: nameFrom(name),
        size: bytes.length,
        content,
        createdAt: yield* DateTime.now,
      });

      yield* store.add(file, bytes, shown);

      return file;
    });

    const add = Effect.fn("Files.add")((name: string, bytes: Uint8Array, agentId?: AgentId) =>
      keep(name, bytes, read(bytes, agentId)),
    );

    const addVoiceNote = Effect.fn("Files.addVoiceNote")(function* (
      bytes: Uint8Array,
      agentId: AgentId,
    ) {
      const recording = yield* Effect.fromOption(reader.recording(bytes)).pipe(
        Effect.mapError(() => new FileRefused({ why: "unknown" })),
      );

      const { text, by } = yield* writtenOut(recording, agentId);

      const file = yield* keep(
        `voice note.${recording.format}`,
        bytes,
        Effect.succeed({
          content: FileContent.cases.VoiceNote.make({ by }),
          pictures: [],
          text: "",
        }),
      );

      return { file, text };
    });

    const remove = Effect.fn("Files.delete")(function* (fileId: FileId) {
      yield* store.delete(fileId, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor: Actor.cases.You.make({}),
      });
    });

    const sweep = Effect.gen(function* () {
      yield* store.dropUnsent(DateTime.subtract(yield* DateTime.now, { days: 1 }));
    }).pipe(
      Effect.catchCause((cause) => Effect.logError("Files never sent are still kept", cause)),
    );

    yield* Effect.forkScoped(Effect.repeat(sweep, Schedule.spaced("1 hour")));

    return Service.of({
      add,
      addVoiceNote,
      get: store.get,
      original: store.original,
      picture: store.picture,
      sent: store.sent,
      sentIn: store.sentIn,
      delete: remove,
    });
  }),
);

export * as Files from "./files.ts";
