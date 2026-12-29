import { error } from "@sveltejs/kit";
import { Files } from "@goodbots/core/files";
import { FileId } from "@goodbots/domain/file";
import { Effect, Option, Schema } from "effect";
import { asDownload } from "#lib/server/as-download.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import type { RequestHandler } from "./$types";

const noFile = () => error(404, "This file is gone.");

/** The file as it came, to save. */
export const GET: RequestHandler = async ({ params }) => {
  const fileId = Option.getOrElse(Schema.decodeOption(FileId)(params.fileId), noFile);

  const { name, bytes } = await CoreRuntime.run(
    Files.Service.use((files) =>
      Effect.all({
        name: Effect.map(files.get(fileId), ({ name }) => name),
        bytes: files.original(fileId),
      }),
    ),
    noFile,
  );

  return asDownload(name, bytes);
};
