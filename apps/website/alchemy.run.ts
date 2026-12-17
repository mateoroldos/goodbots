import { Website, providers, state as cloudflareState } from "@alchemy.run/cloudflare";
import { Stack, Stage } from "alchemy";
import { localState } from "alchemy/State";
import { Effect, Layer } from "effect";

// CI publishes the prod stage with `bun run deploy`. `npm_execpath= bunx alchemy dev` runs it locally and creates
// nothing in the cloud. Clearing npm_execpath keeps the CLI on Node, as slopstudio does: on Bun, beta.84 missed a dev loader.
const isProduction = Effect.map(Stage, (stage) => stage === "prod");

// The landing page: `astro build` writes dist/, served as an assets-only Worker with no code of its own.
export const Site = Website.StaticSite("Site", {
  name: "goodbots-website",
  command: "bun run build",
  outdir: "dist",
  compatibility: { date: "2026-12-15" },
  assets: { notFoundHandling: "404-page" },
  dev: { command: "bun run dev" },
});

// Prod's state lives in the account's Cloudflare state store, so it carries from one CI run to the next; other stages
// stay in .alchemy/.
const state = Layer.unwrap(
  Effect.map(isProduction, (production) => (production ? cloudflareState() : localState())),
);

export default Stack(
  "goodbots-website",
  { providers: providers(), state },
  Effect.gen(function* () {
    const site = yield* Site;

    return { url: site.url };
  }),
);
