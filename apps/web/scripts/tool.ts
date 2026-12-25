import { join } from "node:path";
import { BunRuntime } from "@effect/platform-bun";
import { Console, Effect } from "effect";
import { runnerImport } from "vite";
import type { ToolCommand } from "../src/lib/server/tool-command.ts";

// The command's code carries the files goodbots writes in `tools/`, which only Vite can bring in.
const { module } = await runnerImport<typeof ToolCommand>(
  join(import.meta.dir, "../src/lib/server/tool-command.ts"),
  { configFile: false, logLevel: "error" },
);

// The terminal closed. Said as the signal that ends the tool too.
process.on("SIGHUP", () => process.kill(process.pid, "SIGTERM"));

module.run(process.argv.slice(2)).pipe(
  // What a tool left running can hold this process's output, and so the process.
  Effect.andThen(Effect.sync(() => process.exit(0))),
  Effect.tapError(({ message }) => Console.error(message)),
  Effect.tapDefect((defect) => Console.error(defect)),
  // Said above, without a stack for what isn't a bug.
  BunRuntime.runMain({ disableErrorReporting: true }),
);
