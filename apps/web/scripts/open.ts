import { BunRuntime, BunServices } from "@effect/platform-bun";
import { DeviceLinks } from "@goodbots/core/device-links";
import { Console, Effect, FileSystem, Layer, Option, Path, Redacted } from "effect";
import { Digest } from "effect/crypto";
import { layerWebCrypto } from "effect/crypto/SecureRandom";
import { encode, renderUnicodeCompact } from "uqr";
import { isThisMachine } from "../src/lib/connections/return-address.ts";
import { SignInFolder } from "../src/lib/server/sign-in-folder.ts";

const usage = `bun run open

Makes a link that signs one browser in to the goodbots that runs here, and opens it. It works once, for 10 minutes.
It takes no options. Set GOODBOTS_DATABASE where goodbots has it set, so both look in the same place.`;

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

/** Whether a goodbots answers at `origin`. Where something listens, it waits for the answer, however late. */
const answers = (origin: string) =>
  Effect.promise((signal) => {
    // A proxy set in the environment can't reach this machine.
    for (const name of ["NO_PROXY", "no_proxy"]) {
      process.env[name] = `${process.env[name] ?? ""},127.0.0.1,localhost,[::1]`;
    }

    return fetch(`${origin}/api/health`, {
      signal,
      // Nothing secret is sent. Whether to trust a certificate made at home is for your browser to say, as you open the link.
      tls: { rejectUnauthorized: false },
    }).then(
      ({ ok }) => ok,
      () => false,
    );
  });

/** Makes a link that signs one browser in, and prints it. It is written by who asked for it, never to a log. */
const open = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* SignInFolder.folder;

  const origin = yield* SignInFolder.address.pipe(
    Effect.catchReason("PlatformError", "NotFound", () =>
      Effect.fail(
        `No goodbots has run on ${path.dirname(folder)} yet. Start it, wait until it answers, then run this again. If it runs with GOODBOTS_DATABASE set, set it here too.`,
      ),
    ),
    Effect.catchTag("PlatformError", ({ reason }) =>
      Effect.fail(`Can't read ${folder} (${reason._tag}). Run this as the user goodbots runs as.`),
    ),
  );

  const isHere = isThisMachine(new URL(origin).hostname);

  const saysItStarts = Console.error(
    `goodbots is starting at ${origin}. Waiting for it to answer.`,
  ).pipe(Effect.delay("2 seconds"), Effect.andThen(Effect.never));

  // `bun run dev` takes a connection long before its first answer, as it compiles for it.
  const answer = yield* answers(origin).pipe(
    Effect.raceFirst(isHere ? saysItStarts : Effect.never),
    Effect.timeoutOption(isHere ? "2 minutes" : "2 seconds"),
  );

  const isUp = Option.getOrElse(answer, () => false);

  // Any other address may answer your browser and not this machine.
  if (!isUp && isHere) {
    return yield* Effect.fail(
      Option.isSome(answer)
        ? `goodbots isn't running at ${origin}. Start it, then run this again.`
        : `goodbots didn't answer at ${origin} in 2 minutes. Look at what it says where you started it.`,
    );
  }

  const token = yield* DeviceLinks.Service.use((links) => links.make).pipe(
    Effect.provide(SignInFolder.links.pipe(Layer.provide([Digest.layerWebCrypto, layerWebCrypto]))),
  );

  const link = `${origin}/sign-in#${Redacted.value(token)}`;
  const qr = fits(link) ? `\n${qrOf(link)}\n` : "";

  yield* Console.log(
    `Open this in the browser to sign in. It works once, for 10 minutes:\n\n${link}\n${qr}`,
  );

  if (!isUp) {
    return yield* Console.error(
      `goodbots doesn't answer this machine at ${origin}. If it doesn't run, start it before you open the link.`,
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

/** What was asked for: the link, or how to ask. */
const asked = Effect.suspend(() => {
  const [option] = process.argv.slice(2);

  if (option === undefined) {
    return open;
  }

  return option === "--help" || option === "-h"
    ? Console.log(usage)
    : Effect.fail(`"${option}" isn't an option of this command.\n\n${usage}`);
});

asked.pipe(
  Effect.tapError((message) => Console.error(message)),
  Effect.provide(BunServices.layer),
  BunRuntime.runMain({ disableErrorReporting: true }),
);
