import { assert, it } from "@effect/vitest";
import { Agents } from "@goodbots/core/agents";
import { AgentId } from "@goodbots/domain/agent";
import { Array, Cause, Effect, Exit, FileSystem, Layer, Path, Record } from "effect";
import { WorkspaceAgents } from "./agents.ts";

const randalId = "agt_0193b2c4-5d6e-7f80-9a1b-2c3d4e5f6a7b";

const files: Record<string, string> = {
  "workspace/agents/randal.md": `---\nid: ${randalId}\nname: Randal\n---\n\nYou plan trips.\n`,
  "workspace/agents/windows.md":
    "---\r\nid: agt_0193b2c4-5d6e-7f80-9a1b-000000000002\r\nname: Win\r\n---\r\nHi.\r\n",
  "workspace/agents/twin.md": `---\nid: ${randalId}\nname: Twin\n---\nSame id.`,
  "workspace/agents/broken.md": "---\nid: [unclosed\n---\n",
  "workspace/agents/notes.txt": "not an agent",
  "workspace/agents/careful.md":
    "---\nid: agt_0193b2c4-5d6e-7f80-9a1b-000000000003\nname: Careful\nrules:\n  SetProjectStatus: ask\n  SendEmail: never\n---\nHi.\n",
  "workspace/agents/vague.md":
    "---\nid: agt_0193b2c4-5d6e-7f80-9a1b-000000000004\nname: Vague\nrules:\n  SendEmail: sometimes\n---\nHi.\n",
};

const workspace = WorkspaceAgents.layer({ folder: "workspace" }).pipe(
  Layer.provide([
    FileSystem.layerNoop({
      readDirectory: () =>
        Effect.succeed([
          "windows.md",
          "twin.md",
          "randal.md",
          "broken.md",
          "notes.txt",
          "careful.md",
          "vague.md",
        ]),
      readFileString: (path) => Effect.fromOption(Record.get(files, path)).pipe(Effect.orDie),
    }),
    Path.layer,
  ]),
);

it.effect("reads each agent file, skipping ones that don't parse and later duplicates", () =>
  Effect.gen(function* () {
    const agents = yield* Agents.Service;

    const randal = yield* agents.get(AgentId.make(randalId));

    assert.deepStrictEqual(
      Array.map(yield* agents.list, ({ name }) => name),
      ["Careful", "Randal", "Win"],
    );
    assert.strictEqual(randal.instructions, "You plan trips.");
  }).pipe(Effect.provide(workspace)),
);

it.effect(
  "reads an agent's rule per tool, and skips a file whose rule isn't allow, ask or never",
  () =>
    Effect.gen(function* () {
      const agents = yield* Agents.Service;

      const careful = yield* agents.get(AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000003"));

      const vague = yield* Effect.flip(
        agents.get(AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000004")),
      );

      assert.deepStrictEqual(careful.agent.rules, { SetProjectStatus: "ask", SendEmail: "never" });
      assert.strictEqual(vague._tag, "AgentNotFound");
    }).pipe(Effect.provide(workspace)),
);

it.effect("answers AgentNotFound for an id no file has", () =>
  Effect.gen(function* () {
    const agents = yield* Agents.Service;

    const error = yield* Effect.flip(
      agents.get(AgentId.make("agt_0193b2c4-5d6e-7f80-9a1b-000000000009")),
    );

    assert.strictEqual(error._tag, "AgentNotFound");
  }).pipe(Effect.provide(workspace)),
);

it.effect("refuses to start when the workspace has no agents folder", () =>
  Effect.gen(function* () {
    const missing = WorkspaceAgents.layer({ folder: "missing" }).pipe(
      Layer.provide([FileSystem.layerNoop({}), Path.layer]),
    );

    const exit = yield* Effect.exit(Effect.scoped(Layer.build(missing)));

    assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
  }),
);
