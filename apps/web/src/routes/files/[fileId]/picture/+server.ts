import { error } from "@sveltejs/kit";
import { Files } from "@goodbots/core/files";
import { FileContent, FileId, FileNotFound } from "@goodbots/domain/file";
import { Effect, Option, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import type { RequestHandler } from "./$types";

const noPicture = () => error(404, "This picture is gone.");

/** The picture goodbots made of a file, which is what its agent sees. */
export const GET: RequestHandler = async ({ params }) => {
  const fileId = Option.getOrElse(Schema.decodeOption(FileId)(params.fileId), noPicture);

  const { mediaType, bytes } = await CoreRuntime.run(
    Files.Service.use((files) =>
      Effect.all({
        mediaType: Effect.flatMap(files.get(fileId), ({ content }) =>
          FileContent.guards.Picture(content)
            ? Effect.succeed(content.mediaType)
            : new FileNotFound({ fileId }),
        ),
        bytes: files.picture(fileId, 0),
      }),
    ),
    noPicture,
  );

  return new Response(new Uint8Array(bytes), { headers: { "content-type": mediaType } });
};
