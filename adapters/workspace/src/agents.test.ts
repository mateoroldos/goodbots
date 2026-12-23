import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Agents } from "@goodbots/core/agents";
import { AgentId } from "@goodbots/domain/agent";
import { Array, Effect, FileSystem, Layer, Logger, Path, Record } from "effect";
import { WorkspaceAgents } from "./agents.ts";

const files: Record<string, string> = {
  "workspace/agents/randal.md": "---\nname: Randal\n---\n\nYou plan trips.\n",
  "workspace/agents/windows.md": "---\r\nname: Win\r\n---\r\nHi.\r\n",
  "workspace/agents/Trip planner.md": "---\nname: Trip planner\n---\nNot an id.",
  "workspace/agents/broken.md": "---\nname: [unclosed\n---\n",
  "workspace/agents/notes.txt": "not an agent",
  "workspace/agents/careful.md":
    "---\nname: Careful\nrules:\n  SetProjectStatus: ask\n  SendEmail: never\n---\nHi.\n",
  "workspace/agents/vague.md": "---\nname: Vague\nrules:\n  SendEmail: sometimes\n---\nHi.\n",
};

/** The files above in a folder of their own. */
const workspace = Layer.unwrap(
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped();

    yield* fileSystem.makeDirectory(path.join(root, "workspace", "agents"), { recursive: true });
    yield* Effect.forEach(Record.toEntries(files), ([file, content]) =>
      fileSystem.writeFileString(path.join(root, file), content),
    );

    return WorkspaceAgents.layer({ folder: path.join(root, "workspace") });
  }),
).pipe(Layer.provide(BunServices.layer));

it.effect(
  "names each agent by its file, skipping files that don't parse or aren't named as an id",
  () =>
    Effect.gen(function* () {
      const agents = yield* Agents.Service;

      const randal = yield* agents.get(AgentId.make("randal"));

      assert.deepStrictEqual(
        Array.map(yield* agents.list, ({ id, name }) => [id, name]),
        [
          ["careful", "Careful"],
          ["randal", "Randal"],
          ["windows", "Win"],
        ],
      );
      assert.strictEqual(randal.instructions, "You plan trips.");
    }).pipe(Effect.provide(workspace)),
);

it.effect(
  "reads an agent's rule per tool, and skips a file whose rule isn't allow, ask-after-outside, ask or never",
  () =>
    Effect.gen(function* () {
      const agents = yield* Agents.Service;

      const careful = yield* agents.get(AgentId.make("careful"));

      const vague = yield* Effect.flip(agents.get(AgentId.make("vague")));

      assert.deepStrictEqual(careful.agent.rules, { SetProjectStatus: "ask", SendEmail: "never" });
      assert.strictEqual(vague._tag, "AgentNotFound");
    }).pipe(Effect.provide(workspace)),
);

it.effect("answers AgentNotFound for an id no file has", () =>
  Effect.gen(function* () {
    const agents = yield* Agents.Service;

    const error = yield* Effect.flip(agents.get(AgentId.make("stranger")));

    assert.strictEqual(error._tag, "AgentNotFound");
  }).pipe(Effect.provide(workspace)),
);

it.effect("logs once that an agent's rule names no tool, however often its file is read", () => {
  const logged: Array<unknown> = [];

  const logger = Logger.make(({ message }) => {
    logged.push(message);
  });

  return Effect.gen(function* () {
    const agents = yield* Agents.Service;

    yield* agents.list;
    yield* agents.list;

    assert.deepStrictEqual(
      Array.filter(logged.flat(), (line) => `${line}`.includes("rules.")),
      ["agents/careful.md, rules.SendEmail: no tool has this name, so it does nothing"],
    );
  }).pipe(Effect.provide(workspace), Effect.provide(Logger.layer([logger])));
});
