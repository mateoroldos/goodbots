import { BunRuntime, BunServices } from "@effect/platform-bun";
import { DeviceLinks } from "@goodbots/core/device-links";
import { Console, Effect, FileSystem, Layer, Path, Redacted } from "effect";
import { Digest } from "effect/crypto";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { encode, renderUnicodeCompact } from "uqr";
import { SignInFolder } from "../src/lib/server/sign-in-folder.ts";

const qrOptions = { border: 2 };

/** Black on white whatever the terminal's colours, or a dark one shows a code that few cameras read. A block here is a light square. */
const qrOf = (link: string) =>
  renderUnicodeCompact(link, qrOptions)
    .split("\n")
    .map((line) => `\u001B[38;5;231;48;5;16m${line}\u001B[0m`)
    .join("\n");

/** Whether there is a terminal, wide enough to show the code of `link` whole. */
const fits = (link: string) =>
  process.stdout.isTTY && process.stdout.columns >= encode(link, qrOptions).size;

/** The program that opens a page in your browser, unless you are looking at another computer's terminal. */
const opener = () => {
  const { SSH_CONNECTION, DISPLAY, WAYLAND_DISPLAY } = process.env;

  if (!process.stdout.isTTY || SSH_CONNECTION) {
    return undefined;
  }

  if (process.platform === "darwin") {
    return "open";
  }

  return DISPLAY || WAYLAND_DISPLAY ? "xdg-open" : undefined;
};

/** Whether a goodbots answers at `origin`. */
const answers = (origin: string) =>
  Effect.promise(() =>
    fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(2000) }).then(
      ({ ok }) => ok,
      () => false,
    ),
  );

/** Makes a link that signs one browser in, and prints it. It is written by who asked for it, never to a log. */
const open = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* SignInFolder.folder;

  const origin = yield* SignInFolder.address.pipe(
    Effect.mapError(
      () => `No goodbots has run on ${folder} yet. Start it first, then run this again.`,
    ),
  );

  const token = yield* DeviceLinks.Service.use((links) => links.make).pipe(
    Effect.provide(SignInFolder.links.pipe(Layer.provide([Digest.layerWebCrypto, layerWebCrypto]))),
  );

  const link = `${origin}/sign-in#${Redacted.value(token)}`;
  const qr = fits(link) ? `\n${qrOf(link)}\n` : "";

  yield* Console.log(
    `Open this in the browser to sign in. It works once, for 10 minutes:\n\n${link}\n${qr}`,
  );

  if (!(yield* answers(origin))) {
    yield* Console.error(
      `goodbots doesn't answer at ${origin}. Start it before you open the link.`,
    );
  }

  const program = opener();
  // A page only you can read, not the link itself: every user of this computer sees what a program is started with.
  const page = path.join(folder, "open.html");

  if (program !== undefined) {
    yield* fileSystem.writeFileString(
      page,
      `<!doctype html><meta http-equiv="refresh" content="0;url=${link}">`,
      { mode: 0o600 },
    );

    // It may be missing: the link is there to copy.
    yield* Effect.ignore(
      Effect.try(() =>
        Bun.spawn([program, page], { stdio: ["ignore", "ignore", "ignore"] }).unref(),
      ),
    );
  }
});

open.pipe(
  Effect.tapError((message) => Console.error(message)),
  Effect.provide(BunServices.layer),
  BunRuntime.runMain({ disableErrorReporting: true }),
);
