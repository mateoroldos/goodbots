import type { Links } from "@goodbots/core/links";
import type { Memories } from "@goodbots/core/memories";
import type { Schedules } from "@goodbots/core/schedules";
import type { Tasks } from "@goodbots/core/tasks";
import type { Agent } from "@goodbots/domain/agent";
import type { Approval } from "@goodbots/domain/approval";
import { Requester } from "@goodbots/domain/approval";
import type { Connection } from "@goodbots/domain/connection";
import { Reach, partsOf } from "@goodbots/domain/connection";
import { Given } from "@goodbots/domain/given";
import type { Memory, MemoryId } from "@goodbots/domain/memory";
import type { Project, ProjectId } from "@goodbots/domain/project";
import type { Settings } from "@goodbots/domain/settings";
import { Array, Effect, Option, Schema } from "effect";
import { agentName } from "#lib/agents/agent-name.ts";
import { oneLine, quotedName, readable, startOf } from "#lib/text/agent-text.ts";
import type { Asked, CallView } from "#lib/tools/call-view.ts";
import { callView, changesSchedule, forgets } from "#lib/tools/call-view.ts";
import { whyAsked } from "#lib/tools/why-asked.ts";

/** What an approval's words are read from. */
export interface Known {
  readonly agents: ReadonlyArray<Agent>;
  readonly projects: ReadonlyArray<Project>;
  readonly memories: Memories.Interface;
  readonly schedules: Schedules.Interface;
  readonly links: Links.Interface;
  readonly tasks: Tasks.Interface;
  /** As `goodbots.yaml` has them now, which is where an approved call goes. */
  readonly settings: Pick<Settings, "connections">;
}

/** An approval in words, for whatever shows it. */
export interface ApprovalWords {
  /** Who asks: your agent's name, or the outside agent's in quotes, such as "claude-code". */
  readonly who: string;
  readonly asked: Asked;
  /** What the call does. */
  readonly call: CallView;
  /** The project the call acts in. */
  readonly project: Project | undefined;
  /** What the agent said it is for. */
  readonly reason: string | undefined;
  /** What made the call ask, when goodbots' rules did. */
  readonly why: string | undefined;
  /** Where to see the memories `why` names. */
  readonly memories: GivenMemories | undefined;
}

/** The memories an approval's thread was given with outside text behind them, on the Memory page. */
export interface GivenMemories {
  /** What the memory says, when it is the only one. */
  readonly says: string | undefined;
  /** The memory, when it is the only one. */
  readonly id: MemoryId | undefined;
  /** The place all of them are in. None when they are in more than one. */
  readonly place: string | undefined;
}

/** Where a memory is on the Memory page. */
const placeOf = ({ projectId }: Memory) => projectId ?? "everywhere";

/**
 * None when `notes`, what the thread can read now, hold none of them: a forgotten one's words don't come back, and one
 * with no outside text behind it any more holds yours, which aren't quoted as outside text.
 */
export const givenMemories = (
  { given }: Pick<Approval, "given">,
  notes: ReadonlyArray<Memory>,
): GivenMemories | undefined => {
  const ids = (given ?? []).flatMap((one) => (Given.guards.Memory(one) ? [one.memoryId] : []));

  const [memory, ...others] = notes.filter(
    ({ id, origins }) => origins !== undefined && ids.includes(id),
  );

  if (memory === undefined) {
    return undefined;
  }

  const place = others.every((other) => placeOf(other) === placeOf(memory))
    ? placeOf(memory)
    : undefined;

  return ids.length === 1
    ? {
        says: readable(startOf(oneLine(memory.text), 200)),
        id: memory.id,
        place,
      }
    : { says: undefined, id: undefined, place };
};

/** Where the connection that the tool `name` is of leads, when that is on the web. */
const addressOf = (name: string, connections: ReadonlyArray<Connection>) =>
  Option.flatMap(partsOf(name), ({ connection }) =>
    Array.findFirst(connections, ({ id }) => id === connection),
  ).pipe(
    Option.flatMap(({ reach }) =>
      Reach.guards.Web(reach) ? Option.some(reach.url) : Option.none(),
    ),
    Option.getOrUndefined,
  );

const naming = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String }));

/** What a call names by its id of those on its project's Board, by `list`: none for a call that names anything else. */
const onBoard = <Item extends { readonly id: string }>(
  { projectId, call }: Approval,
  list: (projectId: ProjectId) => Effect.Effect<ReadonlyArray<Item>>,
) => {
  const named = naming(call.params);

  return Option.isSome(named) && projectId !== undefined
    ? Effect.map(list(projectId), (items) => items.find(({ id }) => id === named.value.id))
    : Effect.succeed(undefined);
};

export const approvalWords = (approval: Approval, known: Known) =>
  Effect.gen(function* () {
    const notes = yield* known.memories.readableIn(approval.projectId);

    const schedule = yield* Option.match(changesSchedule(approval), {
      onNone: () => Effect.succeed(undefined),
      onSome: (id) => Effect.orElseSucceed(known.schedules.get(id), () => undefined),
    });

    const memory = Option.flatMap(forgets(approval), (memoryId) =>
      Array.findFirst(notes, ({ id }) => id === memoryId),
    );

    const link = yield* onBoard(approval, known.links.list);
    const task = yield* onBoard(approval, known.tasks.list);

    const asked = {
      call: approval.call,
      isOutside: Requester.guards.Outside(approval.requester),
      ruledBy: approval.ruledBy,
      read: approval.read,
      given: approval.given,
    };

    const project = known.projects.find(({ id }) => id === approval.projectId);

    return {
      who: Requester.match(approval.requester, {
        Agent: ({ agentId }) => agentName(known.agents, agentId),
        Outside: ({ client }) => readable(quotedName(client)),
      }),
      asked,
      call: callView(asked, {
        project,
        memory: Option.getOrUndefined(memory),
        schedule,
        link,
        task,
        isWaiting: approval.status === "pending",
        address: addressOf(approval.call.name, known.settings.connections),
      }),
      project,
      reason: approval.reason && readable(approval.reason),
      why: whyAsked(approval),
      memories: givenMemories(approval, notes),
    } satisfies ApprovalWords;
  });
