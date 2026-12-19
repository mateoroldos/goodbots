import { Array, Effect, FileSystem, Layer, Path, Schema, String } from "effect";

export interface Options {
  /** The workspace folder, as an absolute path. */
  readonly folder: string;
}

/** The file that makes a folder a workspace. */
const marker = "goodbots.yaml";

const markerContent =
  "# Settings for this workspace. goodbots recognizes the folder by this file, so keep it.\nversion: 1\n";

/** What a folder can hold and still become a workspace: agents you put there first, and what systems and git leave. */
const allowed = [".DS_Store", ".git", "agents", "lost+found"];

/** A folder with files of something else, such as your home folder set by mistake: goodbots leaves it untouched. */
class NotAWorkspace extends Schema.TaggedError<NotAWorkspace, { readonly brand: unique symbol }>()(
  "WorkspaceFolder.NotAWorkspace",
  { folder: Schema.String, found: Schema.Array(Schema.String) },
) {
  override get message() {
    const some = Array.join(Array.take(this.found, 3), ", ");
    const more = this.found.length > 3 ? ", …" : "";

    return `${this.folder} has other files (${some}${more}) and no ${marker}, so it isn't a goodbots workspace. Point GOODBOTS_WORKSPACE at an empty folder, or add an empty ${marker} if this is your workspace.`;
  }
}

/** Makes `folder` a workspace when it is new, by writing the marker. */
const open = Effect.fn("WorkspaceFolder.open")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  yield* fileSystem.makeDirectory(folder, { recursive: true });

  const entries = yield* fileSystem.readDirectory(folder);

  if (Array.contains(entries, marker)) {
    return;
  }

  const found = Array.difference(entries, allowed);

  if (Array.isReadonlyArrayNonEmpty(found)) {
    return yield* new NotAWorkspace({ folder, found: Array.sort(found, String.Order) });
  }

  yield* fileSystem.writeFileString(path.join(folder, marker), markerContent);
  yield* Effect.logInfo(`New workspace at ${folder}`);
});

/** The workspace folder, ready before anything reads it. */
export const layer = ({ folder }: Options) => Layer.effectDiscard(open(folder));

export * as WorkspaceFolder from "./folder.ts";
