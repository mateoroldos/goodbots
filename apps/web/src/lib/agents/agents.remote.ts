import { error, invalid, redirect } from "@sveltejs/kit";
import { resolve } from "$app/paths";
import { command, form, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { History } from "@goodbots/core/history";
import { Threads } from "@goodbots/core/threads";
import { Versions } from "@goodbots/core/versions";
import { Actor } from "@goodbots/domain/activity";
import { AgentDraft, AgentId, visible } from "@goodbots/domain/agent";
import type { Written as WrittenRule } from "@goodbots/domain/rule";
import { Rule } from "@goodbots/domain/rule";
import { CommitId } from "@goodbots/domain/thread";
import type { Version } from "@goodbots/domain/version";
import { editMessages } from "@goodbots/domain/version";
import { Array, DateTime, Effect, Match, Record, Schema, SchemaGetter, String } from "effect";
import { changeWords } from "#lib/agents/version-words.ts";
import { settingsFaults } from "#lib/agents/tool-groups.ts";
import { isFirstRun } from "#lib/first-run/is-first-run.ts";
import { answering } from "#lib/models/provider-name.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
import { shownProblem } from "#lib/tools/shown-problem.ts";

/**
 * The agents you can start a thread with, each with its face, if its file has one, and who answers when it names its model; and
 * the files goodbots can't read one from. Read together, so a file you fix is never missing from both.
 */
export const listAgents = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const agents = yield* Agents.Service;

      const broken = yield* agents.broken;

      return {
        agents: Array.map(yield* agents.list, ({ id, name, face, model }) => ({
          id,
          name,
          face,
          /** Who answers, when its file names one. */
          model: model && answering(String.isString(model) ? model : model[0]),
        })),
        broken,
      };
    }),
  ),
);

export type ListedAgent = Awaited<ReturnType<typeof listAgents>>["agents"][number];

/** What goodbots.yaml has to do with a rule. */
const installOf = (by: WrittenRule["by"]) =>
  Match.valueTags(by, {
    InstallFile: () => "sets" as const,
    InstallUnreadable: () => "unreadable" as const,
    Default: () => undefined,
    AgentFile: () => undefined,
  });

/**
 * The tools a thread has for an agent, with what the install has set up: each with its rule, its own line in the
 * agent's file and the rule it has without it, the service that runs it, what a source outside goodbots says of it, and
 * what goodbots.yaml has to do with the rule. With the rule for all the tools of each connection. `faults` says what
 * goodbots can't tell in goodbots.yaml. Nothing when no agent has this id.
 */
export const agentTools = query(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.tools(agentId)).pipe(
      Effect.map(({ tools, connections, warnings }) => ({
        tools: Array.map(tools, ({ name, service, source, rule, own, inherited, by }) => ({
          name,
          service,
          source: source && {
            name: source.name,
            description: readable(source.description),
            from: readable(source.from),
          },
          rule,
          own,
          inherited,
          install: installOf(by),
        })),
        connections: Record.map(connections, ({ key, rule, own, inherited, reading, by }) => ({
          name: key,
          rule,
          reading,
          own,
          inherited,
          install: installOf(by),
        })),
        faults: settingsFaults(warnings),
      })),
    ),
    () => undefined,
  ),
);

/** What is wrong now with the tools an agent has from outside goodbots, each with what it is about. */
export const toolProblems = query(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.toolProblems(agentId)).pipe(
      Effect.map(Array.map(shownProblem)),
    ),
    () => [],
  ),
);

/** Changes a tool's own line in an agent's file from the one the page shows; no rule means no line. */
export const setToolRule = command(
  Schema.toStandardSchemaV1(
    Schema.Struct({
      agentId: AgentId,
      tool: Schema.NonEmptyString,
      from: Schema.optional(Rule),
      to: Schema.optional(Rule),
    }),
  ),
  ({ agentId, tool, from, to }) =>
    CoreRuntime.run(
      History.Service.use((history) =>
        history.setRule(agentId, { tool, from, to }, Actor.cases.You.make({})),
      ),
      (failure) =>
        Match.valueTags(failure, {
          AgentNotFound: () =>
            error(404, `goodbots can't read agents/${agentId}.md any more, so nothing was saved.`),
          AgentChanged: () =>
            error(
              409,
              `This rule changed in agents/${agentId}.md meanwhile, so nothing was saved. Choose again.`,
            ),
          SaveRefused: ({ reason }) => error(409, reason),
        }),
    ).then(() => agentTools(agentId).refresh()),
);

/** What an agent's file tells it. Nothing when no agent has this id. */
export const agentInstructions = query(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.get(agentId)).pipe(
      Effect.map(({ instructions }) => readable(instructions.trim())),
    ),
    () => undefined,
  ),
);

/** What you write in an agent's form. */
const Written = Schema.Struct({
  ...AgentDraft.fields,
  name: Schema.Trim.check(Schema.isPattern(visible, { message: "Give your agent a name." })),
  // A form sends its lines as Windows ends them.
  instructions: Schema.Trim.pipe(
    Schema.decode({
      decode: SchemaGetter.transform((text: string) => text.replaceAll("\r\n", "\n")),
      encode: SchemaGetter.passthrough(),
    }),
  ).check(
    Schema.isNonEmpty({ message: "Say what it's for, in a line or more." }),
    Schema.isMaxLength(200_000, { message: "That's too long: 200,000 characters at most." }),
  ),
});

/** Creates an agent and goes where you can write to it: its page, or Home for the first one, which goes on from there. */
export const createAgent = form(Schema.toStandardSchemaV1(Written), (draft, issue) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const history = yield* History.Service;
      const agents = yield* Agents.Service;
      const threads = yield* Threads.Service;

      const agentId = yield* history.create(draft, Actor.cases.You.make({}));

      const isStarting = isFirstRun({
        agents: yield* agents.list,
        threads: yield* threads.list,
      });

      return isStarting ? resolve("/") : resolve("/agents/[agentId]", { agentId });
    }),
    (failure) =>
      Match.valueTags(failure, {
        AgentIdTaken: ({ agentId }) =>
          invalid(
            issue.name(`The file agents/${agentId}.md is there already. Choose another name.`),
          ),
        SaveRefused: ({ reason }) => invalid(reason),
      }),
  ).then((next) =>
    listAgents()
      .refresh()
      .then(() => redirect(303, next)),
  ),
);

/** An agent as its file reads now, to edit; none when no file has the name. */
export const openAgent = query(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.open(agentId)).pipe(
      Effect.map(({ agent: { name, face }, instructions, digest }) => ({
        name,
        ...(face && { face }),
        instructions,
        digest,
      })),
    ),
    () => undefined,
  ),
);

/** Saves what you changed in an agent's file, and goes back to its page. */
export const editAgent = form(
  Schema.toStandardSchemaV1(
    Schema.Struct({ ...Written.fields, agentId: AgentId, digest: Schema.String }),
  ),
  ({ agentId, digest, ...draft }) =>
    CoreRuntime.run(
      History.Service.use((history) =>
        history.edit(agentId, draft, digest, Actor.cases.You.make({})),
      ),
      (failure) =>
        Match.valueTags(failure, {
          AgentNotFound: () =>
            invalid(`goodbots can't read agents/${agentId}.md any more, so nothing was saved.`),
          AgentChanged: () =>
            invalid(
              `agents/${agentId}.md changed since you opened it. Copy what you want to keep, then cancel and open Edit again: it shows what the file says now.`,
            ),
          SaveRefused: ({ reason }) => invalid(reason),
        }),
    ).then(() =>
      listAgents()
        .refresh()
        .then(() => redirect(303, resolve("/agents/[agentId]", { agentId }))),
    ),
);

/** The words for a version: what it changed, when all goodbots called it is an edit, else how whoever made it called it. */
const saidOf = (agentId: AgentId, { id, message }: Version) =>
  Array.contains(Record.values(editMessages), message)
    ? Versions.Service.use((versions) => versions.changed(agentId, id)).pipe(
        Effect.map((parts) =>
          Array.isReadonlyArrayNonEmpty(parts) ? changeWords(parts) : message,
        ),
      )
    : Effect.succeed(message);

/** The version that changed an agent's file last. Nothing when none did. */
export const latestVersion = query(Schema.toStandardSchemaV1(AgentId), (agentId) =>
  CoreRuntime.run(
    Versions.Service.use((versions) => versions.of(agentId)).pipe(
      Effect.map(({ versions: [latest] }) => latest?.id),
    ),
  ),
);

/**
 * The versions that changed an agent's file, newest first: the first page, or the one after the version `after`. It has
 * git read each edit, to say what it changed, so only the list of them asks for it.
 */
export const agentVersions = query(
  Schema.toStandardSchemaV1(Schema.Struct({ agentId: AgentId, after: Schema.optional(CommitId) })),
  ({ agentId, after }) =>
    CoreRuntime.run(
      Versions.Service.use((versions) => versions.of(agentId, after)).pipe(
        Effect.flatMap(({ versions, hasMore }) =>
          Effect.forEach(
            versions,
            (version) =>
              Effect.map(saidOf(agentId, version), (message) => ({
                id: version.id,
                author: version.author,
                at: DateTime.formatIso(version.at),
                message,
              })),
            { concurrency: 4 },
          ).pipe(Effect.map((versions) => ({ versions, hasMore }))),
        ),
      ),
    ),
);

/**
 * What one version changed in an agent's file: each changed part, as lines of words kept, added and removed. Nothing
 * when no version with this id changed the file, which the page says in the version's place.
 */
export const versionDiff = query(
  Schema.toStandardSchemaV1(Schema.Struct({ agentId: AgentId, versionId: CommitId })),
  ({ agentId, versionId }) =>
    CoreRuntime.run(
      Versions.Service.use((versions) => versions.diff(agentId, versionId)).pipe(
        Effect.map(({ parts }) => parts),
      ),
      () => undefined,
    ),
);

/** Takes back what a version changed in an agent's file, unless the file changed again since. */
export const undoVersion = command(
  Schema.toStandardSchemaV1(Schema.Struct({ agentId: AgentId, versionId: CommitId })),
  ({ agentId, versionId }) =>
    CoreRuntime.run(
      History.Service.use((history) => history.undo(agentId, versionId, Actor.cases.You.make({}))),
      (failure) =>
        Match.valueTags(failure, {
          AgentChanged: () =>
            error(
              409,
              "Nothing was undone: its file changed again since, or goodbots can't read its versions now.",
            ),
          VersionNotFound: () => error(404, "The version before this one isn't in the history."),
          SaveRefused: ({ reason }) => error(409, reason),
        }),
    ).then(async () => {
      await Promise.all([latestVersion(agentId).refresh(), agentInstructions(agentId).refresh()]);
    }),
);

/**
 * Writes an agent's file as one of its versions left it, as a new version by you, and answers whether it made one:
 * a file that already reads that way gets none. The history then starts with that version, and the agent is there
 * again if its file was gone.
 */
export const restoreVersion = command(
  Schema.toStandardSchemaV1(Schema.Struct({ agentId: AgentId, versionId: CommitId })),
  ({ agentId, versionId }) =>
    CoreRuntime.run(
      History.Service.use((history) =>
        history.restore(agentId, versionId, Actor.cases.You.make({})),
      ),
      (failure) =>
        Match.valueTags(failure, {
          VersionNotFound: () => error(404, "This version isn't in the history."),
          SaveRefused: ({ reason }) => error(409, reason),
        }),
    ).then(async (made) => {
      // The key the page asks its first page of versions with.
      await Promise.all([
        agentVersions({ agentId, after: undefined }).refresh(),
        listAgents().refresh(),
        agentInstructions(agentId).refresh(),
        agentTools(agentId).refresh(),
      ]);

      return made;
    }),
);
