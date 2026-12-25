import type { ProgramReach } from "@goodbots/domain/connection";
import { Disconnected } from "@goodbots/domain/connection";
import { OutsideText } from "@goodbots/core/outside-text";
import { ProgramVariables } from "@goodbots/core/program-variables";
import { SecretText } from "@goodbots/core/secret-text";
import { Deferred, Effect, Option, Stream } from "effect";
import { McpClient } from "effect/ai";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * How much of what it prints is kept, in characters, and how much of that you read. Once the start is cut off, the
 * first ones kept can be the end of a secret, so they are dropped.
 */
const most = { kept: 64_000, dropped: 10_000, shown: 300 };

/** How long it has to end once its output closed, and its last words to arrive: a program it started can hold those. */
const toEnd = "100 millis";

/** One run of the program. */
interface Run {
  printed: string;
  readonly hasPrinted: Deferred.Deferred<void>;
  /** Ends when nobody reads its answers any more: it ended, or said something that is no message. */
  readonly isUnread: Deferred.Deferred<void>;
  readonly exited: Effect.Effect<void>;
}

/**
 * How goodbots speaks with a program it runs in `folder`, given only `secrets`, those its line names. The program ends with
 * the scope of its transport.
 */
export const make = Effect.fnUntraced(function* (
  { command: words }: ProgramReach,
  secrets: SecretText.Secrets,
  folder: string,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const env = yield* ProgramVariables.current;
  const [program, ...args] = words;

  const command = ChildProcess.make(program, args, {
    // Never goodbots' own folder: Bun gives a program the `.env` of the folder it starts in.
    cwd: folder,
    env: { ...env, ...secrets },
  });

  let last: Run | undefined;

  /** Keeps what the program prints to stderr, which Effect's transport passes over. */
  const listening = ChildProcessSpawner.make((asked) =>
    Effect.gen(function* () {
      last = undefined;

      const child = yield* spawner.spawn(asked);

      const run: Run = {
        printed: "",
        hasPrinted: yield* Deferred.make<void>(),
        isUnread: yield* Deferred.make<void>(),
        exited: Effect.ignore(child.exitStatus),
      };

      last = run;

      return ChildProcessSpawner.makeHandle({
        ...child,
        stdout: Stream.ensuring(child.stdout, Deferred.succeed(run.isUnread, undefined)),
        stderr: child.stderr.pipe(
          Stream.decodeText(),
          Stream.tap((text) =>
            Effect.sync(() => {
              run.printed = (run.printed + text).slice(-most.kept);
            }),
          ),
          Stream.drain,
          Stream.ensuring(Deferred.succeed(run.hasPrinted, undefined)),
        ),
      });
    }),
  );

  /** Why the program isn't there to answer. */
  const whyGone = Effect.gen(function* (): Effect.fn.Return<Disconnected> {
    if (last === undefined) {
      return Disconnected.cases.CannotStart.make({ program });
    }

    // Its output closes a moment before it ends.
    if (Option.isNone(yield* Effect.timeoutOption(last.exited, toEnd))) {
      return Disconnected.cases.BadAnswer.make({});
    }

    yield* Effect.timeoutOption(Deferred.await(last.hasPrinted), toEnd);

    const { printed } = last;
    const whole = printed.length < most.kept ? printed : printed.slice(most.dropped);
    const said = OutsideText.repeated(SecretText.hidden(whole, secrets, { isCut: false }));

    return Disconnected.cases.Stopped.make({ said: said.slice(-most.shown) });
  });

  return {
    transport: (protocol: McpClient.Transport["protocol"]) =>
      McpClient.stdio({ command, protocol }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, listening),
      ),
    known: () => secrets,
    whyGone,
    /** Fails once the program ends by itself, or can't be understood any more. */
    gone: Effect.suspend(() =>
      last === undefined ? Effect.void : Deferred.await(last.isUnread),
    ).pipe(Effect.andThen(whyGone), Effect.flatMap(Effect.fail)),
  };
});

export * as ConnectionProgram from "./connection-program.ts";
