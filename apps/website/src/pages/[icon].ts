// The site's icons, made from the mark when the site is built.
import type { APIRoute, GetStaticPaths } from "astro";
import mark from "@goodbots/ui/brand/mark.svg?raw";
import christmasMark from "@goodbots/ui/brand/mark-christmas.svg?raw";
import { ico, png } from "../brand/png.ts";

const icons = new Map<string, () => Promise<Buffer>>(
  Object.entries({
    "favicon.svg": async () => Buffer.from(mark),
    "favicon-christmas.svg": async () => Buffer.from(christmasMark),
    // For browsers that show no SVG icon.
    "favicon.ico": async () => ico(await png({ svg: mark, scale: 2 }), 32),
    "apple-touch-icon.png": () =>
      png({ svg: mark, scale: 8, square: { size: 180, fill: "#ffffff" } }),
  }),
);

export const getStaticPaths = (() =>
  [...icons.keys()].map((icon) => ({ params: { icon } }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const body = await icons.get(params["icon"] ?? "")?.();

  return body === undefined
    ? new Response(null, { status: 404 })
    : new Response(new Uint8Array(body));
};
