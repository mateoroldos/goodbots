import type { Memories } from "@goodbots/core/memories";
import type { Agent } from "@goodbots/domain/agent";
import type { Approval } from "@goodbots/domain/approval";
import { Requester } from "@goodbots/domain/approval";
import type { Project } from "@goodbots/domain/project";
import { Array, Effect, Option } from "effect";
import { agentName } from "#lib/agents/agent-name.ts";
import { readable } from "#lib/text/agent-text.ts";
import type { Asked, CallView } from "#lib/tools/call-view.ts";
import { callView, forgets } from "#lib/tools/call-view.ts";
import { whyAsked } from "#lib/tools/why-asked.ts";

/** What an approval's words are read from. */
export interface Known {
  readonly agents: ReadonlyArray<Agent>;
  readonly projects: ReadonlyArray<Project>;
  readonly memories: Memories.Interface;
}

/** An approval in words, for whatever shows it. */
export interface ApprovalWords {
  /** Who asks: your agent's name, or the outside agent's, such as claude-code. */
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
}

/** The memory a Forget names, while its thread can still read it. */
const memoryOf = (memories: Memories.Interface, approval: Approval) =>
  Option.match(forgets(approval), {
    onNone: () => Effect.succeedNone,
    onSome: (memoryId) =>
      Effect.map(memories.readableIn(approval.projectId), (all) =>
        Array.findFirst(all, ({ id }) => id === memoryId),
      ),
  });

export const approvalWords = (approval: Approval, { agents, projects, memories }: Known) =>
  Effect.map(memoryOf(memories, approval), (memory): ApprovalWords => {
    const asked = {
      call: approval.call,
      isOutside: Requester.guards.Outside(approval.requester),
      ruledBy: approval.ruledBy,
      read: approval.read,
      given: approval.given,
    };

    const project = projects.find(({ id }) => id === approval.projectId);

    return {
      who: Requester.match(approval.requester, {
        Agent: ({ agentId }) => agentName(agents, agentId),
        Outside: ({ client }) => readable(client),
      }),
      asked,
      call: callView(asked, { project, memory: Option.getOrUndefined(memory) }),
      project,
      reason: approval.reason && readable(approval.reason),
      why: whyAsked(approval),
    };
  });
