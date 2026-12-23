// The brand page's downloads, made from the drawings when the site is built.
import type { APIRoute, GetStaticPaths } from "astro";
import { zipSync } from "fflate";
import { files } from "../../brand/files.ts";

const everything = "goodbots-brand.zip";

export const getStaticPaths = (() =>
  [...files.keys(), everything].map((file) => ({ params: { file } }))) satisfies GetStaticPaths;

async function zip() {
  const entries = await Promise.all(
    [...files].map(async ([name, make]): Promise<[string, Uint8Array]> => [
      name,
      new Uint8Array(Buffer.from(await make())),
    ]),
  );

  return zipSync(Object.fromEntries(entries));
}

export const GET: APIRoute = async ({ params }) => {
  const name = params["file"] ?? "";

  if (name === everything) {
    return new Response(await zip());
  }

  const make = files.get(name);

  return make === undefined
    ? new Response(null, { status: 404 })
    : new Response(new Uint8Array(Buffer.from(await make())));
};
