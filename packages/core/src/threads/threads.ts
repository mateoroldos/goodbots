import { Action, ActivityId, Actor, changeStartedUnasked } from "@goodbots/domain/activity";
import type { ToolProblem } from "@goodbots/domain/tool-problem";
import type { Agent, AgentId, AgentNotFound } from "@goodbots/domain/agent";
import {
  Author,
  Message,
  MessageId,
  MessageIdTaken,
  filesOf,
  textOf,
  callIdIn,
} from "@goodbots/domain/message";
import type { FilePart, FirstMessage, ToolResultPart, Usage } from "@goodbots/domain/message";
import { FileNotFound } from "@goodbots/domain/file";
import type { FileId } from "@goodbots/domain/file";
import type { ProjectNotFound } from "@goodbots/domain/project";
import type { Settings as Install } from "@goodbots/domain/settings";
import type { CommitId, StartThread, ThreadNotFound } from "@goodbots/domain/thread";
import { Thread, ThreadId, titleFrom } from "@goodbots/domain/thread";
import type { Run, RunId, Schedule } from "@goodbots/domain/schedule";
import { Requester } from "@goodbots/domain/approval";
import type { ConnectionRule } from "@goodbots/domain/rule";
import { RuledBy, connectionRuleOf, ruleFor } from "@goodbots/domain/rule";
import type { Approval } from "@goodbots/domain/approval";
import { Event, Trigger, Turn, TurnId, unfinishedStatuses } from "@goodbots/domain/turn";
import {
  Array,
  Cause,
  Clock,
  Context,
  DateTime,
  Duration,
  Effect,
  Equal,
  ExecutionPlan,
  Exit,
  Fiber,
  FiberMap,
  Layer,
  Match,
  Option,
  Predicate,
  RcMap,
  Record,
  Ref,
  Scope,
  Result,
  Schema,
  Semaphore,
  Stream,
  String,
  SubscriptionRef,
} from "effect";
import type { Types } from "effect";
import { LanguageModel } from "effect/ai";
import { SecureRandom } from "effect/crypto/SecureRandom";
import { ActivityLog } from "../activity/activity-log.ts";
import { Agents } from "../agents/agents.ts";
import { Approvals } from "../approvals/approvals.ts";
import { FileStore } from "../files/file-store.ts";
import { ShownFiles } from "../files/shown-files.ts";
import { Models } from "../models/models.ts";
import { modelsOf } from "../models/models-of.ts";
import { Settings } from "../settings/settings.ts";
import { Steps } from "../steps/steps.ts";
import { OutsideOrigins } from "../tools/origins.ts";
import { InstructionTools } from "../tools/instruction-tools.ts";
import { MemoryTools } from "../tools/memory-tools.ts";
import { ThreadTools } from "../tools/thread-tools.ts";
import { ToolRules } from "../tools/tool-rules.ts";
import { ToolSource } from "../tools/tool-source.ts";
import { Held } from "../web/held.ts";
import { Results } from "./results.ts";
import { Versions } from "../versions/versions.ts";
import { Begun } from "./begun.ts";
import { CallsMade } from "./calls-made.ts";
import { EmptyReply, Failures, TurnFailed } from "./failures.ts";
import type { TurnError } from "./failures.ts";
import type { AllGiven } from "@goodbots/domain/given";
import { ownTools } from "@goodbots/domain/tool-problem";
import type { Origins } from "@goodbots/domain/origin";
import { ProjectContext } from "./project-context.ts";
import { StepParts } from "./step-parts.ts";
import { StepPrompt } from "./step-prompt.ts";
import { Summary } from "./summary.ts";
import { Title } from "./title.ts";
import { MemoryStore } from "../memory/memory-store.ts";
import { ProjectStore } from "../projects/project-store.ts";
import { ThreadStore } from "./thread-store.ts";

/**
 * Where a thread stands: each change to its messages or turns counts `count` one up from when goodbots started,
 * which `run` names. A conversation read at a lower count, or in another run, is out of date.
 */
export interface Revision {
  readonly run: string;
  readonly count: number;
}

/** A thread as stored: its messages and its turns, oldest first, read at `revision`. */
export interface Conversation {
  readonly thread: Thread;
  readonly messages: ReadonlyArray<Message>;
  readonly turns: ReadonlyArray<Turn>;
  /** The text from outside goodbots the thread read, and what it was given with such text behind it. */
  readonly read: Origins | undefined;
  readonly given: AllGiven | undefined;
  readonly revision: Revision;
}

/** The reply a running turn has written so far. */
export interface Draft {
  readonly turnId: TurnId;
  readonly text: string;
  /** The calls running now, the first to start first. */
  readonly calls: ReadonlyArray<Steps.Call>;
}

/**
 * Every thread's revision count in this `run`, and every draft. A thread not changed since goodbots started has no
 * count, which counts as 0.
 */
export interface Followed {
  readonly run: string;
  readonly revisions: ReadonlyMap<ThreadId, number>;
  readonly drafts: ReadonlyMap<ThreadId, Draft>;
  /** The threads whose agent is at work: a turn runs or is about to. One that waits on you is not. */
  readonly working: ReadonlySet<ThreadId>;
}

/** Conversations between you and an agent. Each thread runs one turn at a time, whoever sends. */
export interface Interface {
  /** Stores a thread with no message in it, under the title you give. */
  readonly start: (input: StartThread) => Effect.Effect<Thread, AgentNotFound | ProjectNotFound>;
  /**
   * Starts a thread with your first message, as `post` takes one: a thread is stored once it has something in it.
   * Its title is `titleFrom` the message, or its first file's name when you wrote nothing. Sent again, the message starts no second thread: it answers with
   * the one it started, and is refused if it names another agent or project than that thread's.
   */
  readonly startWith: (
    input: FirstMessage,
  ) => Effect.Effect<Thread, AgentNotFound | ProjectNotFound | MessageIdTaken | FileNotFound>;
  /**
   * Stores your message and queues the turn it starts, then returns your message: `follow` shows the turn run.
   * You name the message, so posting it again stores and runs it once.
   * The turn asks the agent and stores its reply; your message stays if it fails. It ends interrupted only when
   * you stop it, and fails as cut off when goodbots stops. A turn that runs already takes your message at its next step, and the queued turn
   * is gone. While a turn waits on you, your message joins it instead, and starts no turn.
   * Its `files` were added before, and belong to no other thread; without any, `text` isn't empty.
   */
  readonly post: (
    threadId: ThreadId,
    messageId: MessageId,
    text: string,
    files?: ReadonlyArray<FileId>,
  ) => Effect.Effect<Message, ThreadNotFound | AgentNotFound | MessageIdTaken | FileNotFound>;
  /**
   * Starts a run of a schedule: a thread named after the run, whose first message is what the schedule asks. Started
   * again, it answers with the thread it started, and asks nothing twice. The threads of runs stay out of `list` until you write in one.
   */
  readonly startRun: (schedule: Schedule, run: Run) => Effect.Effect<Thread, AgentNotFound>;
  /**
   * Stops the thread's unfinished turns: the one running, and those queued or waiting. Each ends interrupted, and what
   * it still asks you is denied in your name.
   */
  readonly stop: (threadId: ThreadId) => Effect.Effect<void, ThreadNotFound>;
  /**
   * Has the agent answer your last message after all, once what failed its turn is fixed: the same turn runs again.
   * Answers false, and changes nothing, unless the thread's last turn failed before the agent wrote or did anything:
   * past that, trying again could do something twice.
   */
  readonly tryAgain: (threadId: ThreadId) => Effect.Effect<boolean, ThreadNotFound>;
  /** Gives the thread the title you wrote. */
  readonly rename: (threadId: ThreadId, title: string) => Effect.Effect<Thread, ThreadNotFound>;
  /** The thread by its id. */
  readonly get: (threadId: ThreadId) => Effect.Effect<Thread, ThreadNotFound>;
  /** Newest first, without the runs of schedules you haven't written in. */
  readonly list: Effect.Effect<ReadonlyArray<Thread>>;
  /** The threads whose last turn failed, runs of schedules too. */
  readonly failed: Effect.Effect<ReadonlyArray<ThreadId>>;
  /**
   * The tools a thread in a project has for this agent now, each with its rule: also those it never allows. With the
   * rule for all the tools of each connection, by its name, and the warnings of the settings those rules come from.
   */
  readonly tools: (agentId: AgentId) => Effect.Effect<
    {
      readonly tools: ReadonlyArray<Steps.ShownTool>;
      readonly connections: Readonly<Record<string, ConnectionRule>>;
    } & Pick<Install, "warnings">,
    AgentNotFound
  >;
  /** What is wrong now with the tools this agent would have from outside goodbots. */
  readonly toolProblems: (
    agentId: AgentId,
  ) => Effect.Effect<ReadonlyArray<ToolProblem>, AgentNotFound>;
  /** Oldest first. */
  readonly history: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<Message>, ThreadNotFound>;
  /** The thread as stored now. */
  readonly conversation: (threadId: ThreadId) => Effect.Effect<Conversation, ThreadNotFound>;
  /**
   * Every thread's revision and draft, and which are at work, now, then again after each change: one stream for all threads, so a reader
   * follows any of them at once, and reads a conversation again when its revision moves past it. A draft is the
   * reply a running turn has written so far, held in memory only: the turn stores each step as a message once it
   * ends, or what it wrote once it is cut short.
   */
  readonly follow: Stream.Stream<Followed>;
}

export { EmptyReply, TurnFailed } from "./failures.ts";

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/Threads") {}

/** What a call answers when you denied it. */
const denied =
  "Denied by the user. It did not run. Don't retry it or reach the same result another way; ask the user.";

/** What a call you approved answers when no tool has its name now. */
const gone =
  "The call the user approved did not run: its tool is gone, couldn't be loaded, or is left out. It stays unavailable for the rest of this turn: tell the user.";

/** What each call that still waited on you answers when you stopped the agent. */
const stoppedHere =
  "The user stopped you here. It did not run. Don't go on with it unless they ask.";

/** Whether a call has this result because you stopped the agent before it ran. */
export const wasStopped = ({ result }: typeof ToolResultPart.Type) => result === stoppedHere;

/** Whether a call has this result because you denied it. */
export const wasDenied = ({ result }: typeof ToolResultPart.Type) => result === denied;

const isUnknown = Schema.is(Schema.toEncoded(ToolSource.OutcomeUnknown));

/**
 * Your time zone: the one in `goodbots.yaml`, or else the machine's. None when that is UTC, as a server often is
 * wherever you are.
 */
const zoneOf = ({ timezone }: Install) =>
  timezone === undefined
    ? Option.liftPredicate(DateTime.zoneMakeLocal(), ({ id }) => id !== "UTC" && id !== "Etc/UTC")
    : Option.some(timezone);

/** Whether a call has this result because goodbots can't tell what it did: it may have run. */
export const mayHaveRun = ({ result }: typeof ToolResultPart.Type) =>
  result === StepPrompt.stopped || isUnknown(result);

/** Why a call has this result without reaching its tool, where a person would ask. */
export const whyNotRun = ({ result }: typeof ToolResultPart.Type) => {
  if (ToolRules.isRefusal(result)) {
    return "refused" as const;
  }

  return result === gone ? ("gone" as const) : undefined;
};

/** The UUID in an id, for the id of another thing that goes by the same one. */
const uuidOf = (id: MessageId | RunId) => id.slice(id.indexOf("_") + 1);

/** The thread a first message starts. It takes the message's id, so the message sent again finds it. */
export const startedBy = (messageId: MessageId) => ThreadId.fromUuid(uuidOf(messageId));

/** The field that records `version`, left out when there is none. */
const startedOn = Option.match({
  onNone: () => ({}),
  onSome: (version: CommitId) => ({ startedOn: version }),
});

/** What `readAgent` read: the agent, if its file is there, the install's settings, and the version that holds both. */
interface AgentRead {
  readonly found: Result.Result<Agents.Definition, AgentNotFound>;
  readonly install: Install;
  readonly version: Option.Option<CommitId>;
}

/** The name of the model a step asks, as `provider/model`. */
class Asked extends Context.Service<Asked, string>()("@goodbots/core/Threads/Asked") {}

/**
 * What a turn runs on: its thread, and the agent, the install's settings and the tools from outside goodbots, as read
 * once when it starts or resumes. Every step takes the same one.
 */
interface Snapshot {
  readonly thread: Thread;
  readonly turnId: TurnId;
  readonly agent: Agent;
  /** The agent's own, what is wrong with the tools it would have, and to remember what you say. */
  readonly instructions: string;
  readonly install: Install;
  readonly listed: ReadonlyArray<ToolSource.Listed>;
  readonly scheduling: ThreadTools.On["scheduling"];
  /** What a model cut short had written, until a step is stored: the next model may write its own reply instead. */
  readonly unkept: Ref.Ref<string>;
  /** The models that refused the thread's pictures in this turn. */
  readonly blind: Ref.Ref<ReadonlySet<string>>;
  /** When the models were first asked for the step the turn is on, in milliseconds, and how often again. */
  readonly asked: Ref.Ref<{ readonly at: number; readonly waited: number }>;
}

/** Whether a message came with a file `ReadFile` reads. */
const holdsText = (message: Message) =>
  Array.some(filesOf(message), ({ content }) => ShownFiles.charsOf(content) > 0);

const holdsPictures = (message: Message) =>
  Array.some(filesOf(message), ({ content }) => ShownFiles.picturesOf([content], Infinity) > 0);

/** The agent's steps in a turn, oldest first, summaries left out. */
const stepsIn = (history: ReadonlyArray<Message>, turnId: TurnId) =>
  Array.filter(
    history,
    (message) =>
      message.turnId === turnId &&
      Author.guards.Agent(message.author) &&
      !Summary.summarises(message),
  );

/** The calls of a stored step that have no result yet. */
const unansweredIn = ({ parts }: Message) => {
  const answered = new Set(
    Array.filterMap(parts, (part) =>
      part.type === "tool-result" ? Result.succeed(part.id) : Result.failVoid,
    ),
  );

  return Array.filterMap(parts, (part) =>
    part.type === "tool-call" && !answered.has(part.id) ? Result.succeed(part) : Result.failVoid,
  );
};

/** Whether you answered "Stop here" when goodbots asked if the agent should go on. */
export const isStop = ({ status, ruledBy }: Approval) =>
  status === "denied" && ruledBy !== undefined && RuledBy.guards.ManyCalls(ruledBy);

/** The agent, as who asks for a turn's approvals. */
const requesterOf = (thread: Thread, turnId: TurnId) =>
  Requester.cases.Agent.make({ agentId: thread.agentId, threadId: thread.id, turnId });

/** Logs what broke a turn. Runs after the turn's status is stored, so a defect in storing it is logged too. */
const logBug = (turnId: TurnId) => (cause: Cause.Cause<TurnError>) =>
  Failures.isBug(cause)
    ? Effect.logError("A turn broke", cause).pipe(Effect.annotateLogs({ turnId }))
    : Effect.void;

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const store = yield* ThreadStore.Service;
    const projects = yield* ProjectStore.Service;
    const memories = yield* MemoryStore.Service;
    const agents = yield* Agents.Service;
    const versions = yield* Versions.Service;
    const models = yield* Models.Service;
    const settings = yield* Settings.Service;

    const approvals = yield* Approvals.Service;
    const scope = yield* Scope.Scope;

    // Said at the start, beside which search is set up: the install's rule is the way to turn search off.
    const search = ruleFor(
      { rules: undefined, install: (yield* settings.current).rules },
      { name: "WebSearch", changes: false, serves: false },
    );

    if (search.rule === "never" && "key" in search.by) {
      yield* Effect.logInfo(
        `Web search: never used, as goodbots.yaml's rules say ${search.by.key}: never`,
      );
    }

    const sources = yield* ToolSource.Sources;
    const log = yield* ActivityLog.Service;
    const files = yield* FileStore.Service;

    // Stop and resume settle a waiting turn one at a time: each sees the other's write, and its fiber.
    const control = yield* Semaphore.make(1);
    const steps = yield* Steps.Service;
    const random = yield* SecureRandom;

    const locks = yield* RcMap.make({
      lookup: (_: ThreadId) => Semaphore.make(1),
      idleTimeToLive: "1 minute",
    });

    /** Turns that are queued or running. Closing the layer's scope interrupts them. */
    const turns = yield* FiberMap.make<TurnId, "done" | "waiting", TurnError>();

    /** Each new thread a model is naming. */
    const titles = yield* FiberMap.make<ThreadId>();

    /** Each thread's draft, while its turn writes a reply. */
    const drafts = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, Draft>>(new Map());

    /** Names this run of goodbots, from the layer's start, which revision counts start from. */
    const thisRun = yield* random.uuidV7();

    /** How many times each thread changed since the layer started. */
    const revisions = yield* SubscriptionRef.make<ReadonlyMap<ThreadId, number>>(new Map());

    // Each write moves its thread's revision after it lands, so a reader that `follow` wakes reads the write.
    const changed = (threadId: ThreadId) =>
      SubscriptionRef.update(revisions, (current) =>
        new Map(current).set(threadId, (current.get(threadId) ?? 0) + 1),
      );

    const working = Effect.map(
      store.unfinished,
      (turns) =>
        new Set(
          Array.filterMap(turns, ({ threadId, status }) =>
            status === "waiting" ? Result.failVoid : Result.succeed(threadId),
          ),
        ),
    );

    const advance = (turnId: TurnId, event: Event) =>
      Effect.tap(store.advance(turnId, event), ({ threadId }) => changed(threadId));

    /**
     * The agent and the install's settings as they are now, once edits made outside goodbots are saved, and the
     * version that holds both. A turn reads them here once, so every step runs on the same ones. An edit that
     * lands during the read moves the version, so it reads again; after three reads it names no version rather than
     * one that may not hold what it read.
     */
    const readAgent = Effect.fn("Threads.readAgent")(function* (agentId: AgentId) {
      const read = Effect.gen(function* () {
        const before = yield* versions.current;
        const found = yield* Effect.result(agents.get(agentId));
        const install = yield* settings.current;
        // With no version to name there is nothing to compare, and a second try would log why twice.
        const after = Option.isSome(before) ? yield* versions.current : before;

        return { found, install, version: before, isSettled: Equal.equals(before, after) };
      });

      const { found, install, version, isSettled } = yield* Effect.repeat(read, {
        until: ({ isSettled }) => isSettled,
        times: 2,
      });

      return { found, install, version: isSettled ? version : Option.none() };
    });

    /** What the install's tool sources give now, waiting longer for the tools in `awaited`. */
    const listedUnder = (install: Install, awaited?: ReadonlyArray<string>) =>
      Effect.flatMap(sources(install), (all) =>
        ToolSource.listed(all, ThreadTools.allNames, install.rules, awaited),
      );

    /** What a turn you started makes schedules with. One a schedule started makes none. */
    const schedulingIn = (thread: Thread, turnId: TurnId, install: Install) =>
      Effect.gen(function* () {
        const turns = yield* Effect.orDie(store.turns(thread.id));
        const turn = Array.findFirst(turns, ({ id }) => id === turnId);

        if (Option.exists(turn, ({ trigger }) => Trigger.guards.Schedule(trigger))) {
          return Option.none();
        }

        return Option.some({ zone: zoneOf(install) });
      });

    /** What the turn runs on, which fails when the agent's file is gone. */
    const snapshotOf = (
      thread: Thread,
      turnId: TurnId,
      { found, install }: AgentRead,
      awaited: ReadonlyArray<string> = [],
    ): Effect.Effect<Snapshot, AgentNotFound> =>
      Effect.gen(function* () {
        const { agent, instructions } = yield* Effect.fromResult(found);

        const listed = yield* listedUnder(install, awaited);
        const scheduling = yield* schedulingIn(thread, turnId, install);
        const policy = { rules: agent.rules, install: install.rules };

        return {
          thread,
          turnId,
          agent,
          instructions:
            instructions +
            ToolSource.noted(ToolSource.problemsFor(listed, policy)) +
            // A schedule's run gets the same words each time, and nobody is there to say more.
            (Option.isSome(scheduling) ? MemoryTools.noted(policy) : ""),
          install,
          listed,
          scheduling,
          unkept: yield* Ref.make(""),
          blind: yield* Ref.make<ReadonlySet<string>>(new Set()),
          asked: yield* Ref.make({ at: 0, waited: 0 }),
        };
      });

    /** Stores the thread `input` describes under `id`, started by `actor`. */
    const started = Effect.fnUntraced(function* (
      input: StartThread & Pick<Thread, "scheduleId">,
      id: ThreadId,
      named: Thread["named"],
      actor: Actor = Actor.cases.You.make({}),
    ) {
      const { found, install, version } = yield* readAgent(input.agentId);
      const { agent } = yield* Effect.fromResult(found);

      const thread = Thread.make({
        ...input,
        ...startedOn(version),
        id,
        named,
        createdAt: yield* DateTime.now,
      });

      yield* store.add(thread, {
        activityId: ActivityId.fromUuid(yield* random.uuidV7()),
        actor,
      });

      return { thread, agent, install };
    });

    /**
     * Names the thread from its first message `text` with a model: the `titleModel` of the `install` it started
     * under, else its `agent`'s own models. What the model writes that is no title, or no answer in half a minute, leaves the title it has, as
     * does a title a rename gave meanwhile.
     */
    const titled = Effect.fn("Threads.titled")(function* (
      thread: Thread,
      text: string,
      agent: Agent,
      install: Install,
    ) {
      if (install.titleModel === "off") {
        return;
      }

      const names = install.titleModel ?? modelsOf(agent, install);

      const title = yield* LanguageModel.streamText({ prompt: Title.prompt(text) }).pipe(
        Title.written,
        Effect.withExecutionPlan(
          ExecutionPlan.make(...Array.map(models.chain(names), (provide) => ({ provide }))),
        ),
        Effect.timeoutOption("30 seconds"),
        Effect.map(Option.flatMap(Title.cleaned)),
        Effect.catch(() => Effect.succeedNone),
      );

      if (Option.isNone(title)) {
        yield* Effect.logWarning(
          "Couldn't name the thread with a model; it keeps its first message as its title.",
        ).pipe(Effect.annotateLogs({ threadId: thread.id }));

        return;
      }

      const named = yield* store
        .name(thread.id, title.value, yield* DateTime.now, {
          activityId: ActivityId.fromUuid(yield* random.uuidV7()),
          actor: Actor.cases.Agent.make({ agentId: thread.agentId }),
        })
        .pipe(Effect.catchTag("ThreadNotFound", Effect.die));

      if (Option.isSome(named)) {
        yield* changed(thread.id);
      }
    });

    const start = Effect.fn("Threads.start")(function* (input: StartThread) {
      const { thread } = yield* started(input, ThreadId.fromUuid(yield* random.uuidV7()), "you");

      return thread;
    });

    /** Drops the thread's draft. */
    const forget = (threadId: ThreadId) =>
      SubscriptionRef.update(drafts, (current) => {
        const rest = new Map(current);

        rest.delete(threadId);

        return rest;
      });

    /** A step of the agent's in a turn, as the message that stores it, written now. */
    const agentStep = Effect.fnUntraced(function* (
      thread: Thread,
      turnId: TurnId,
      parts: Message["parts"],
      usage: Option.Option<Usage>,
    ) {
      const step = Message.make({
        id: MessageId.fromUuid(yield* random.uuidV7()),
        threadId: thread.id,
        turnId,
        author: Author.cases.Agent.make({ agentId: thread.agentId }),
        parts,
        createdAt: yield* DateTime.now,
      });

      return Option.match(usage, {
        onNone: () => step,
        onSome: (counted) => Message.make({ ...step, usage: counted }),
      });
    });

    /** Stores what a step cut short left, as `StepParts.cutShort` gives it. */
    const keepCut = ({ thread, turnId, unkept }: Snapshot, parts: Message["parts"]) =>
      Effect.gen(function* () {
        if (!Array.isReadonlyArrayNonEmpty(parts)) {
          return;
        }

        yield* store.append(yield* agentStep(thread, turnId, parts, Option.none()));
        yield* Ref.set(unkept, "");

        yield* changed(thread.id);
      }).pipe(Effect.orDie);

    /**
     * What `thread` holds of the web, from its messages as `stored` and from the sites you allowed for it: those of
     * the page calls you approved, in the turns that made any.
     */
    const heldIn = (thread: Thread, stored: ReadonlyArray<Message>) =>
      Effect.gen(function* () {
        const turns = Array.dedupe(
          Array.filterMap(stored, ({ turnId, parts }) =>
            Array.some(parts, (part) => part.type === "tool-call" && part.name === "WebFetch")
              ? Result.succeed(turnId)
              : Result.failVoid,
          ),
        );

        const asked = yield* Effect.forEach(turns, (turnId) =>
          approvals.requestedBy(requesterOf(thread, turnId)),
        );

        return Held.of(stored, Held.allowed(Array.flatten(asked)));
      });

    /** Gives the messages you sent since the last step to the thread's turn, `turnId` if none began, and answers which. */
    const take = (threadId: ThreadId, turnId: TurnId) =>
      Effect.tap(store.take(threadId, turnId), (taker) =>
        Option.isSome(taker) ? changed(threadId) : Effect.void,
      );

    /**
     * The thread's messages as the agent's models read them, but those a queued turn holds, and the smallest window
     * among those models.
     */
    const readable = ({ thread, agent, install }: Snapshot) =>
      Effect.gen(function* () {
        const window = yield* models.window(modelsOf(agent, install));

        const stored = yield* Begun.messages(store, thread.id);

        return { history: Results.bounded(stored, window), window, stored };
      });

    /**
     * Summarises the thread's older messages when `Summary.plan` finds the next prompt near the smallest window
     * among the agent's models, or at once when `over`, as the model said the prompt is too long; so the next prompt
     * is the summary and the newer messages. The model the turn is on writes the summary, without tools. Answers whether
     * it did: when it can't, the step goes on with the whole thread.
     */
    const compact = Effect.fn("Threads.compact")(function* (snapshot: Snapshot, over: boolean) {
      const { thread, instructions, turnId } = snapshot;

      const planned = Summary.plan({ instructions, ...(yield* readable(snapshot)), over });

      if (Option.isNone(planned)) {
        return false;
      }

      const written = yield* LanguageModel.streamText({ prompt: planned.value.prompt }).pipe(
        Stream.runCollect,
        Effect.option,
      );

      const { text, usage } = Summary.writtenOf(Option.getOrElse(written, () => []));

      if (text === "") {
        yield* Effect.logWarning("Couldn't summarise the thread; the step reads all of it.").pipe(
          Effect.annotateLogs({ threadId: thread.id }),
        );

        return false;
      }

      yield* store.append(
        yield* agentStep(
          thread,
          turnId,
          [{ type: "summary", text, keptFrom: planned.value.keptFrom }],
          usage,
        ),
      );

      yield* changed(thread.id);

      return true;
    });

    /** Changes the draft of the turn's reply. */
    const redraft = (
      { thread, turnId }: Snapshot,
      change: (draft: Draft) => Partial<Pick<Draft, "text" | "calls">>,
    ) =>
      SubscriptionRef.update(drafts, (current) => {
        const draft = current.get(thread.id) ?? { turnId, text: "", calls: [] };

        return new Map(current).set(thread.id, { ...draft, ...change(draft) });
      });

    /** Starts the draft over from the text of the turn's steps in `stored`, as what it said before stays said. */
    const startOver = (
      { thread, turnId }: Pick<Snapshot, "thread" | "turnId">,
      stored: ReadonlyArray<Message>,
    ) =>
      SubscriptionRef.update(drafts, (current) => {
        const said = Array.filter(
          Array.map(stepsIn(stored, turnId), textOf),
          (text) => text !== "",
        );

        return new Map(current).set(thread.id, {
          turnId,
          text: Array.join(
            Array.map(said, (text) => `${text}\n\n`),
            "",
          ),
          calls: [],
        });
      });

    /** Adds `delta` to the draft. */
    const write = (snapshot: Snapshot, delta: string) =>
      redraft(snapshot, ({ text }) => ({ text: text + delta }));

    const starts = (snapshot: Snapshot, { id, name, params }: Steps.Call) =>
      redraft(snapshot, ({ calls }) => ({ calls: [...calls, { id, name, params }] }));

    const ends = (snapshot: Snapshot, callId: string) =>
      redraft(snapshot, ({ calls }) => ({ calls: Array.filter(calls, ({ id }) => id !== callId) }));

    /** Follows a step's calls in the draft: each from its start to its result, or until it asks you. */
    const followCall = (snapshot: Snapshot, part: Steps.Part) =>
      Match.value(part).pipe(
        Match.when({ type: "tool-call" }, (call) => starts(snapshot, call)),
        Match.when({ type: "tool-result" }, ({ id, preliminary }) =>
          preliminary ? Effect.void : ends(snapshot, id),
        ),
        Match.when({ type: "tool-approval-request" }, ({ toolCallId }) =>
          ends(snapshot, toolCallId),
        ),
        Match.orElse(() => Effect.void),
      );

    /**
     * Runs the turn's steps from the `n`th: each asks the model once, runs the tools it calls, and stores what it
     * wrote as one message. Done when a step calls no tool, or at the agent's step limit; waiting when a call needs
     * your approval.
     */
    const step: (
      snapshot: Snapshot,
      n: number,
    ) => Effect.Effect<
      "done" | "waiting",
      ThreadNotFound | TurnFailed | EmptyReply,
      LanguageModel.LanguageModel | Asked
    > = Effect.fnUntraced(function* (snapshot: Snapshot, n: number) {
      const { thread, agent, instructions, turnId, install, listed, scheduling } = snapshot;
      const last = agent.steps !== undefined && n >= agent.steps;

      // On the last step, a message waits for a turn of its own, which can use tools.
      if (!last) {
        yield* take(thread.id, turnId);
      }

      yield* compact(snapshot, false);

      const model = yield* Asked;

      const sees = Effect.gen(function* () {
        return !(yield* Ref.get(snapshot.blind)).has(model) && (yield* models.sees(model));
      });

      // Whether the model streamed anything: a refused prompt streams nothing, so asking again repeats nothing.
      const heard = yield* Ref.make(false);

      const request = Effect.gen(function* () {
        const { history, window, stored } = yield* readable(snapshot);
        const { rest } = Summary.unsummarised(history);
        const shown = yield* ShownFiles.load(files, rest, { sees: yield* sees, window });

        return steps
          .stream({
            thread,
            turnId,
            policy: {
              rules: agent.rules,
              install: install.rules,
              outside: OutsideOrigins.of(stored) !== undefined,
            },
            prompt: StepPrompt.of(instructions, history, zoneOf(install), shown, last),
            last,
            // From the thread as stored: an address the model's cut left out is held all the same.
            held: yield* heldIn(thread, stored),
            listed,
            hasText: Array.some(stored, holdsText),
            ofInstructions: InstructionTools.isAsked(stored),
            scheduling,
            made: CallsMade.inSteps(
              stepsIn(stored, turnId),
              yield* approvals.requestedBy(requesterOf(thread, turnId)),
            ),
            beforeChange: Effect.fnUntraced(function* ({ id, name, params }, by) {
              yield* log.record(
                changeStartedUnasked(
                  thread,
                  { turnId, call: { name, params, callId: id }, by },
                  yield* DateTime.now,
                  ActivityId.fromUuid(yield* random.uuidV7()),
                ),
              );
            }),
          })
          .pipe(
            Stream.mapError(
              (error) => new TurnFailed({ threadId: thread.id, reason: error.reason }),
            ),
          );
      });

      const ask = Effect.gen(function* () {
        // The step's calls and results as they arrive: tools run while the model still streams, so a step that
        // fails or stops partway may have run some, which the next model must see.
        const ran = yield* Ref.make<ReadonlyArray<Steps.Part>>([]);
        const wrote = yield* Ref.make("");

        return yield* Stream.unwrap(request).pipe(
          Stream.tap(() => Ref.set(heard, true)),
          Stream.tap((part) =>
            part.type === "text-delta"
              ? Effect.andThen(
                  Ref.update(wrote, String.concat(part.delta)),
                  write(snapshot, part.delta),
                )
              : Effect.void,
          ),
          Stream.tap((part) =>
            StepParts.tellsCalls(part) ? Ref.update(ran, Array.append(part)) : Effect.void,
          ),
          Stream.tap((part) => followCall(snapshot, part)),
          Stream.runCollect,
          Effect.onError(() =>
            Effect.gen(function* () {
              const written = yield* Ref.get(wrote);
              const text = String.trim(written) === "" ? yield* Ref.get(snapshot.unkept) : written;
              const parts = StepParts.cutShort(text, yield* Ref.get(ran), last);

              // The next model goes on from the calls that ran, so the words that led to them stay with them.
              yield* Array.some(parts, ({ type }) => type === "tool-call")
                ? keepCut(snapshot, parts)
                : Ref.set(snapshot.unkept, text);
            }),
          ),
        );
      });

      // A model that refuses the prompt as too long is asked once more, the thread summarised.
      const parts = yield* ask.pipe(
        Effect.catchIf(Failures.overflowed, (error) =>
          Effect.gen(function* () {
            const summarised = !(yield* Ref.get(heard)) && (yield* compact(snapshot, true));

            return summarised ? yield* ask : yield* error;
          }),
        ),
        // One that may refuse the thread's pictures is asked once more, without them.
        Effect.catchIf(Failures.mayNotSee, (error) =>
          Effect.gen(function* () {
            const { rest } = Summary.unsummarised(yield* store.history(thread.id));
            const hadPictures = (yield* sees) && Array.some(rest, holdsPictures);

            if ((yield* Ref.get(heard)) || !hadPictures) {
              return yield* error;
            }

            yield* Ref.update(snapshot.blind, (blind) => new Set([...blind, model]));

            return yield* ask;
          }),
        ),
      );

      const { text, isCut, calls, answered, asked, usage } = StepParts.settle(parts, { last });

      if (text === "" && !Array.isReadonlyArrayNonEmpty(calls)) {
        return yield* new EmptyReply({ threadId: thread.id });
      }

      // Read before the step is stored: its own results came after the model wrote the calls that ask.
      const before = Array.isReadonlyArrayNonEmpty(asked)
        ? yield* Begun.messages(store, thread.id)
        : [];

      const read = OutsideOrigins.readBy(before);
      const given = OutsideOrigins.givenTo(before);

      // Only where your message in this turn held one: the thread needn't say it again below every reply.
      const isUnseen =
        !(yield* sees) &&
        Array.some(
          yield* store.history(thread.id),
          (message) => message.turnId === turnId && holdsPictures(message),
        );

      const stored = yield* agentStep(
        thread,
        turnId,
        [
          ...(isUnseen ? [{ type: "unseen" as const, model }] : []),
          ...(text === "" ? [] : [{ type: "text" as const, text, ...(isCut && { isCut }) }]),
          ...calls,
          ...answered,
        ],
        usage,
      );

      yield* store.append(stored);

      yield* Ref.set(snapshot.unkept, "");
      yield* Ref.set(snapshot.asked, { at: yield* Clock.currentTimeMillis, waited: 0 });

      yield* Effect.forEach(asked, ({ id, name, params, ruling }) => {
        const request: Types.Mutable<Approvals.Request> = {
          requester: requesterOf(thread, turnId),
          call: { name, params, callId: callIdIn(stored.id, id) },
        };

        if (thread.projectId !== undefined) {
          request.projectId = thread.projectId;
        }

        // What the model wrote before its calls says why it makes them.
        if (text !== "") {
          request.reason = text;
        }

        if (ruling !== undefined) {
          request.ruledBy = ruling.by;
        }

        if (read !== undefined) {
          request.read = read;
        }

        if (given !== undefined) {
          request.given = given;
        }

        return approvals.request(request).pipe(Effect.orDie);
      });

      yield* changed(thread.id);

      if (Array.isReadonlyArrayNonEmpty(asked)) {
        return "waiting";
      }

      if (last || !Array.isReadonlyArrayNonEmpty(calls)) {
        return "done";
      }

      // From the steps as stored, without the spaces the model wrote around them: a page cuts the draft by their text.
      yield* startOver(snapshot, yield* store.history(thread.id));

      return yield* step(snapshot, n + 1);
    });

    /**
     * A turn's steps, from the one after those stored: the turn goes on while the model calls tools, up to the
     * agent's step limit.
     */
    const answer = Effect.fn("Threads.answer")(function* (snapshot: Snapshot) {
      const { thread, turnId } = snapshot;

      const stored = yield* store.history(thread.id);

      // A model that answers after another failed drops what that one wrote, and goes on from the steps stored.
      yield* startOver(snapshot, stored);

      return yield* step(snapshot, stepsIn(stored, turnId).length + 1);
    });

    /**
     * Every turn ends: done, failed with a short reason, or interrupted when you stopped it. When goodbots itself stops,
     * a running turn is cut off, and a queued one runs at the next start.
     */
    const end = (turnId: TurnId) => (exit: Exit.Exit<"done" | "waiting", TurnError>) =>
      advance(
        turnId,
        Exit.match(exit, {
          onSuccess: (ended) =>
            ended === "waiting" ? Event.cases.Wait.make({}) : Event.cases.Finish.make({}),
          onFailure: (cause) =>
            !Cause.hasInterruptsOnly(cause)
              ? Failures.of(cause)
              : Predicate.isTagged(scope.state, "Closed")
                ? Event.cases.Fail.make({ reason: "cutOff" })
                : Event.cases.Cancel.make({}),
        }),
      ).pipe(
        // You may have decided its calls before it waited, so a waiting turn checks at once, after this fiber ends.
        Effect.tap((ended) =>
          ended.status === "waiting"
            ? Effect.forkIn(tryResume(ended).pipe(Effect.catchCause(Effect.logError)), scope)
            : Effect.void,
        ),
        Effect.catchTags({
          // Another turn took its message.
          TurnNotFound: () => Effect.void,
          // goodbots stopped before it started.
          TurnConflict: (conflict) =>
            conflict.status === "queued" ? Effect.void : Effect.die(conflict),
        }),
        Effect.orDie,
      );

    /**
     * Waits for the thread's lock, then answers with the agent as it is then. However it ends, the turn's
     * status says so.
     */
    const run = (threadId: ThreadId, turnId: TurnId) =>
      Effect.gen(function* () {
        const lock = yield* RcMap.get(locks, threadId);

        // Until the scope closes, after `end`: the next turn must see whether this one waits on you.
        yield* lock.takeScoped(1);

        // The message goes to another turn when one waits on you, or goes on but is behind this one for the lock.
        if (!Option.contains(yield* take(threadId, turnId), turnId)) {
          return "done" as const;
        }

        const read = yield* Effect.exit(
          Effect.gen(function* () {
            const thread = yield* store.get(threadId);

            return { thread, ...(yield* readAgent(thread.agentId)) };
          }),
        );

        const version = Exit.match(read, {
          onFailure: () => Option.none(),
          onSuccess: ({ version }) => version,
        });

        // Before whatever went wrong in the read fails the turn: only a turn that started can fail.
        yield* advance(turnId, Event.cases.Start.make(startedOn(version))).pipe(Effect.orDie);

        const { thread, ...agentRead } = yield* read;

        return yield* reply(yield* snapshotOf(thread, turnId, agentRead));
      }).pipe(Effect.onExit(end(turnId)), Effect.tapCause(logBug(turnId)), Effect.scoped);

    /**
     * The turn's next steps, from those stored, with the agent's models in turn. When the last one fails too, for a
     * reason that may pass, the turn waits, then asks them all again.
     */
    const askModels = (
      snapshot: Snapshot,
    ): Effect.Effect<"done" | "waiting", Exclude<TurnError, AgentNotFound>> =>
      answer(snapshot).pipe(
        // The next model answers when one fails; a turn fails only when the last one does.
        Effect.withExecutionPlan(
          ExecutionPlan.make(
            ...Array.zipWith(
              models.chain(modelsOf(snapshot.agent, snapshot.install)),
              modelsOf(snapshot.agent, snapshot.install),
              (layer, name) => ({
                provide: Layer.merge(layer, Layer.succeed(Asked, name)),
                while: Failures.providerFailed,
              }),
            ),
          ),
        ),
        Effect.catch((error) =>
          Effect.gen(function* () {
            const { at, waited } = yield* Ref.get(snapshot.asked);
            const took = Duration.millis((yield* Clock.currentTimeMillis) - at);
            const wait = Failures.waitAfter(error, { waited, took });

            if (Option.isNone(wait)) {
              return yield* error;
            }

            yield* Ref.set(snapshot.asked, { at, waited: waited + 1 });
            // A call that was cut off runs no more.
            yield* redraft(snapshot, () => ({ calls: [] }));
            yield* Effect.sleep(wait.value);

            return yield* askModels(snapshot);
          }),
        ),
      );

    /** The turn's reply, or as much of it as was written. */
    const reply = (snapshot: Snapshot) =>
      // The draft goes once the reply is stored, or the turn ends without one.
      Clock.currentTimeMillis.pipe(
        Effect.flatMap((at) => Ref.set(snapshot.asked, { at, waited: 0 })),
        Effect.andThen(askModels(snapshot)),
        // No model wrote a reply after it, so what you saw stays.
        Effect.onError(() =>
          Effect.flatMap(Ref.get(snapshot.unkept), (text) =>
            keepCut(snapshot, StepParts.cutShort(text, [], false)),
          ),
        ),
        Effect.ensuring(forget(snapshot.thread.id)),
      );

    /**
     * Goes on with a resumed turn behind its thread's lock: answers each call its last step asked about as you
     * decided, then takes the next step. An approved call runs once, unless the agent's rules now never allow it.
     * Outside the model's fallbacks, so a model that fails doesn't run it again.
     */
    const resume = (
      thread: Thread,
      turnId: TurnId,
      decided: ReadonlyArray<Approval>,
      agentRead: AgentRead,
    ) =>
      Effect.gen(function* () {
        const lock = yield* RcMap.get(locks, thread.id);

        yield* lock.takeScoped(1);

        const resuming = Effect.gen(function* () {
          const stored = yield* store.history(thread.id);

          const last = yield* Effect.fromOption(Array.last(stepsIn(stored, turnId))).pipe(
            Effect.orDie,
          );

          const asked = unansweredIn(last);

          const approvalOf = ({ id }: (typeof asked)[number]) =>
            Array.findFirst(
              decided,
              ({ call: { callId }, status }) =>
                callId === callIdIn(last.id, id) && status === "approved",
            );

          const awaited = Array.map(
            Array.filter(asked, (call) => Option.isSome(approvalOf(call))),
            ({ name }) => name,
          );

          const snapshot = yield* snapshotOf(thread, turnId, agentRead, awaited);
          const { agent, install, listed, scheduling } = snapshot;

          yield* startOver(snapshot, stored);

          yield* Effect.forEach(asked, (call) =>
            Effect.gen(function* () {
              // The rules as they are written by the time you approved: a step asked only what they allowed then.
              // Only a `never` matters here, and one covers a tool whatever it changes.
              const ruled = ruleFor(
                { rules: agent.rules, install: install.rules },
                {
                  name: call.name,
                  changes: true,
                  serves: Results.readsAgain(call.name),
                },
              );

              const approval = approvalOf(call);

              // A call that fails answers the model with why, like a failure inside a step.
              const answered = Option.isNone(approval)
                ? { isFailure: true, result: denied }
                : ruled.rule === "never"
                  ? { isFailure: true, result: ToolRules.refusal(ruled) }
                  : yield* starts(snapshot, call).pipe(
                      Effect.andThen(
                        steps.call(
                          {
                            thread,
                            turnId,
                            askedAt: approval.value.createdAt,
                            listed,
                            hasText: Array.some(stored, holdsText),
                            ofInstructions: InstructionTools.isAsked(stored),
                            scheduling,
                            held: yield* heldIn(thread, stored),
                          },
                          call,
                        ),
                      ),
                      Effect.catchReason("AiError", "ToolNotFoundError", () =>
                        Effect.succeed({ isFailure: true, result: gone }),
                      ),
                      Effect.catch((error) =>
                        Effect.succeed({ isFailure: true, result: error.message }),
                      ),
                      Effect.ensuring(ends(snapshot, call.id)),
                    );

              // Stored as each call ends, so one that ran keeps its result whatever the next one does.
              yield* store.answer(last.id, [
                { type: "tool-result", id: call.id, name: call.name, ...answered },
              ]);
              yield* changed(thread.id);
            }),
          );

          return yield* reply(snapshot);
        });

        return yield* Effect.ensuring(resuming, forget(thread.id));
      }).pipe(Effect.onExit(end(turnId)), Effect.tapCause(logBug(turnId)), Effect.scoped);

    /**
     * Interrupts the turn's fiber, if it has one, then cancels the turn if it is still unfinished: a fiber already
     * ending as it was interrupted may have left it waiting. Runs under `control`.
     */
    const cancel = (turnId: TurnId) =>
      Effect.andThen(
        FiberMap.remove(turns, turnId),
        advance(turnId, Event.cases.Cancel.make({})).pipe(
          Effect.catchTags({ TurnConflict: () => Effect.void, TurnNotFound: () => Effect.void }),
          Effect.orDie,
        ),
      );

    /** You stopped the turn, so what it still asks of you is denied, in your name. */
    const denyAsked = (thread: Thread, turnId: TurnId) =>
      Effect.gen(function* () {
        const asked = yield* approvals.requestedBy(requesterOf(thread, turnId));

        yield* Effect.forEach(
          Array.filter(asked, ({ status }) => status === "pending"),
          ({ id }) =>
            approvals.decide(id, "denied", Actor.cases.You.make({})).pipe(
              // You approved it at the same moment; the turn is stopped either way.
              Effect.catchTag("ApprovalConflict", () => Effect.void),
              Effect.orDie,
            ),
        );
      });

    /**
     * Answers each call the turn asked you about that it didn't run, but those in `mayHaveRun`, by their approvals' call
     * ids. A stored step has a result for every other call.
     */
    const leaveUnrun = Effect.fnUntraced(function* (
      thread: Thread,
      turnId: TurnId,
      mayHaveRun: ReadonlySet<string | undefined>,
    ) {
      yield* Option.match(Array.last(stepsIn(yield* store.history(thread.id), turnId)), {
        onNone: () => Effect.void,
        onSome: (last) =>
          store.answer(
            last.id,
            Array.filterMap(unansweredIn(last), ({ id, name }) =>
              mayHaveRun.has(callIdIn(last.id, id))
                ? Result.failVoid
                : Result.succeed({
                    type: "tool-result" as const,
                    id,
                    name,
                    isFailure: true,
                    result: stoppedHere,
                  }),
            ),
          ),
      });

      yield* changed(thread.id);
    });

    /**
     * Stops a waiting turn at the call where you chose "Stop here", as `stop` does. None of its step's other waiting
     * calls runs, even one you approved. The turn ends last, so a start after a crash in between stops it again.
     */
    const stopHere = Effect.fnUntraced(function* (thread: Thread, turnId: TurnId) {
      yield* denyAsked(thread, turnId);
      yield* leaveUnrun(thread, turnId, new Set());
      yield* cancel(turnId);
    }, Effect.uninterruptible);

    /**
     * Ends the turn and says which of its calls never ran: all of a turn that waits, and in one that went on, those you
     * hadn't approved. The turn ends first, as nothing else keeps that you stopped it if goodbots stops in between.
     */
    const stopTurn = Effect.fnUntraced(function* (thread: Thread, turnId: TurnId) {
      // Its fiber may be about to make it wait, so its status is read once that ended.
      yield* FiberMap.remove(turns, turnId);

      const isWaiting = Array.some(
        yield* store.turns(thread.id),
        ({ id, status }) => id === turnId && status === "waiting",
      );

      const asked = yield* approvals.requestedBy(requesterOf(thread, turnId));

      yield* cancel(turnId);

      const approved = Array.filter(asked, ({ status }) => status === "approved");

      yield* leaveUnrun(
        thread,
        turnId,
        new Set(isWaiting ? [] : Array.map(approved, ({ call }) => call.callId)),
      );
    });

    /** Runs a turn that ran before. Its last fiber may still be ending; running the next one now would interrupt it. */
    const goOn = (turnId: TurnId, next: Effect.Effect<"done" | "waiting", TurnError>) =>
      Effect.andThen(
        Effect.flatMap(
          FiberMap.get(turns, turnId),
          Option.match({ onNone: () => Effect.void, onSome: Fiber.await }),
        ),
        FiberMap.run(turns, turnId, next),
      );

    /**
     * Resumes a waiting turn once you decided every call it asked about; until then it waits. One "Stop here" stops it
     * at once, whatever else waits.
     */
    const tryResume = (turn: Turn): Effect.Effect<void> =>
      Effect.gen(function* () {
        const thread = yield* store.get(turn.threadId);

        const asked = yield* approvals.requestedBy(requesterOf(thread, turn.id));

        if (Array.some(asked, isStop)) {
          return yield* stopHere(thread, turn.id);
        }

        if (Array.some(asked, ({ status }) => status === "pending")) {
          return;
        }

        // The status moves from waiting once, so of two resumes at once only one goes on.
        const agentRead = yield* readAgent(thread.agentId);

        const resumedOn = Option.match(agentRead.version, {
          onNone: () => ({}),
          onSome: (commit) => ({ resumedOn: commit }),
        });

        const resumed = yield* advance(turn.id, Event.cases.Resume.make(resumedOn)).pipe(
          Effect.as(true),
          Effect.catchTag("TurnConflict", () => Effect.succeed(false)),
        );

        if (resumed) {
          yield* goOn(turn.id, resume(thread, turn.id, asked, agentRead));
        }
      }).pipe(Effect.orDie, (effect) => control.withPermit(effect));

    /** What goodbots knows for `thread` now: where its project stands, and what is remembered. */
    const contextOf = Effect.fnUntraced(function* (thread: Thread) {
      const project =
        thread.projectId === undefined
          ? Option.none()
          : Option.some(yield* projects.get(thread.projectId).pipe(Effect.orDie));

      return ProjectContext.of(project, yield* memories.readableIn(thread.projectId));
    });

    /**
     * Stores a message to the thread's agent and starts the turn that answers it, unless a turn that waits on you
     * takes it. Answers the message as stored.
     */
    const send = Effect.fnUntraced(function* (
      thread: Thread,
      { trigger, ...sent }: Pick<Message, "id" | "author" | "parts"> & Pick<Turn, "trigger">,
    ) {
      const threadId = thread.id;
      const turnId = TurnId.fromUuid(yield* random.uuidV7());
      const now = yield* DateTime.now;

      const message = Message.make({ ...sent, threadId, turnId, createdAt: now });

      const queued = Turn.make({
        id: turnId,
        threadId,
        trigger,
        status: "queued",
        createdAt: now,
        updatedAt: now,
      });

      // Uninterruptible, so a stored turn always gets its fiber. A message stored already has its turn. Under
      // `control`, so a waiting turn can't resume between finding it and joining it.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const waiting = Array.findLast(
            yield* store.turns(threadId),
            ({ status }) => status === "waiting",
          );

          // A turn that waits on you takes your message too: once you decide, its next step reads the results, then
          // your message, and answers both. Its approvals stay yours to decide; Stop is how you drop them.
          if (Option.isSome(waiting)) {
            const stored = yield* store.join(
              Message.make({
                ...message,
                turnId: waiting.value.id,
                // Now, as the step that asks may have been stored since `now`.
                createdAt: yield* DateTime.now,
              }),
            );

            yield* changed(threadId);

            return stored;
          }

          const stored = yield* store.queue(queued, message);

          if (stored.turnId === turnId) {
            yield* changed(threadId);
            yield* FiberMap.run(turns, turnId, run(threadId, turnId));
          }

          return stored;
        }).pipe((effect) => control.withPermit(effect)),
      );
    });

    /** A file as a message of `threadId` holds it, unless it was sent in another thread. */
    const partOf = (threadId: ThreadId) => (fileId: FileId) =>
      Effect.flatMap(
        files.get(fileId),
        ({ threadId: sentIn = threadId, name, content }): Effect.Effect<FilePart, FileNotFound> =>
          sentIn === threadId
            ? Effect.succeed({ type: "file", fileId, name, content })
            : Effect.fail(new FileNotFound({ fileId })),
      );

    const post = Effect.fn("Threads.post")(function* (
      threadId: ThreadId,
      messageId: MessageId,
      text: string,
      added: ReadonlyArray<FileId> = [],
    ) {
      const thread = yield* store.get(threadId);

      yield* agents.get(thread.agentId);

      const sent = yield* Effect.forEach(added, partOf(threadId));

      // The agent reads where the project stands and what is remembered with your first message, then once
      // either changed.
      const context = ProjectContext.next(
        ProjectContext.latest(yield* store.history(threadId)),
        yield* contextOf(thread),
      );

      return yield* send(thread, {
        id: messageId,
        author: Author.cases.You.make({}),
        trigger: Trigger.cases.You.make({}),
        parts: [
          ...Option.toArray(context),
          ...sent,
          ...(text === "" ? [] : [{ type: "text" as const, text }]),
        ],
      });
    });

    const stop = Effect.fn("Threads.stop")(function* (threadId: ThreadId) {
      const thread = yield* store.get(threadId);

      const unfinished = Array.filter(yield* store.turns(threadId), ({ status }) =>
        Array.contains(unfinishedStatuses, status),
      );

      // Newest first, so stopping the running turn never lets a queued one start. Each turn's cancel and denials go
      // together: a stop cut off between them, by its request ending, would leave approvals nothing settles.
      yield* Effect.forEach(Array.reverse(unfinished), ({ id }) =>
        Effect.uninterruptible(
          Effect.andThen(control.withPermit(stopTurn(thread, id)), denyAsked(thread, id)),
        ),
      );
    });

    const tryAgain = Effect.fn("Threads.tryAgain")(function* (threadId: ThreadId) {
      // Uninterruptible, so a queued turn always gets its fiber. Under `control`, so of two tries only one runs it.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const last = Array.last(yield* store.turns(threadId));

          if (Option.isNone(last) || last.value.status !== "failed") {
            return false;
          }

          const { id } = last.value;

          if (Array.isReadonlyArrayNonEmpty(stepsIn(yield* store.history(threadId), id))) {
            return false;
          }

          yield* advance(id, Event.cases.TryAgain.make({})).pipe(Effect.orDie);
          yield* goOn(id, run(threadId, id));

          return true;
        }).pipe((effect) => control.withPermit(effect)),
      );
    });

    // Subscribed before the waiting turns are read, so a decision between the two still resumes its turn.
    const decisions = yield* approvals.decisions;

    yield* Effect.forkScoped(
      Stream.runForEach(decisions, ({ requester }) =>
        Requester.guards.Agent(requester)
          ? Effect.flatMap(store.turns(requester.threadId), (turns) =>
              Effect.forEach(
                Array.filter(
                  turns,
                  ({ id, status }) => id === requester.turnId && status === "waiting",
                ),
                tryResume,
              ),
            ).pipe(Effect.catchCause(Effect.logError))
          : Effect.void,
      ),
    );

    /**
     * Stores the calls that changed something in the step `turn` was in when goodbots stopped: a step is stored when
     * it ends, so only activity has them. Without a result, each reads as one that may have run.
     */
    const keepLost = Effect.fnUntraced(function* ({ id, threadId }: Turn) {
      const thread = yield* store.get(threadId);
      const last = Array.last(stepsIn(yield* store.history(threadId), id));

      const calls = Array.filterMap(yield* log.unaskedIn(id), ({ action, createdAt }) =>
        Action.guards.ChangeStartedUnasked(action) &&
        Option.match(last, {
          onNone: () => true,
          onSome: (step) => DateTime.isGreaterThan(createdAt, step.createdAt),
        })
          ? Result.succeed({
              type: "tool-call" as const,
              id: action.call.callId ?? "",
              name: action.call.name,
              params: action.call.params,
            })
          : Result.failVoid,
      );

      if (Array.isReadonlyArrayNonEmpty(calls)) {
        yield* store.append(yield* agentStep(thread, id, calls, Option.none()));
      }
    });

    // A turn left running by the last process ends cut off, never replayed: the model call or a tool may have
    // half happened. Queued turns run, oldest first, each behind its thread's lock. A waiting turn goes on if you
    // decided its calls but goodbots stopped before it went on.
    const unfinished = yield* store.unfinished;

    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "running"),
      (turn) =>
        // A row it can't read is logged, not fatal: the turn ends all the same, and the server starts.
        keepLost(turn).pipe(
          Effect.catchCause(Effect.logError),
          Effect.andThen(advance(turn.id, Event.cases.Fail.make({ reason: "cutOff" }))),
          Effect.orDie,
        ),
    );

    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "queued"),
      (turn) => FiberMap.run(turns, turn.id, run(turn.threadId, turn.id)),
    );

    // A bad row is logged, not fatal: the server still starts, and the turn stays waiting.
    yield* Effect.forEach(
      Array.filter(unfinished, ({ status }) => status === "waiting"),
      (turn) => tryResume(turn).pipe(Effect.catchCause(Effect.logError)),
    );

    // The revision first: a change after it counts higher, so a reader never takes a stale read for a current one.
    const read = (threadId: ThreadId) =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(revisions);

        const thread = yield* store.get(threadId);
        const messages = yield* store.history(threadId);
        const turns = yield* store.turns(threadId);

        return {
          thread,
          messages,
          turns,
          read: OutsideOrigins.readBy(messages),
          given: OutsideOrigins.givenTo(messages),
          revision: { run: thisRun, count: current.get(threadId) ?? 0 },
        };
      });

    const startWith = Effect.fn("Threads.startWith")(function* ({
      messageId,
      text,
      files: added = [],
      ...input
    }: FirstMessage) {
      const threadId = startedBy(messageId);

      // Uninterruptible, so a request that ends early leaves no thread without its message.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const stored = yield* Effect.option(store.get(threadId));

          // Before the thread is stored, as one without its message would stay.
          const [first] = yield* Effect.forEach(added, partOf(threadId));
          const title = titleFrom(text === "" ? (first?.name ?? "") : text);

          // A thread just started is named beside its first turn, by the agent and settings it started with.
          const fresh = Option.isSome(stored)
            ? undefined
            : yield* started({ ...input, title }, threadId, "message");

          const thread = fresh?.thread ?? Option.getOrThrow(stored);

          // Sent again with another agent or project, it is another message: its id is this thread's.
          if (thread.agentId !== input.agentId || thread.projectId !== input.projectId) {
            return yield* new MessageIdTaken({ messageId });
          }

          // The thread is stored by now.
          yield* post(threadId, messageId, text, added).pipe(
            Effect.catchTag("ThreadNotFound", Effect.die),
          );

          // In its own fiber, so the reply never waits for a name. A file alone gives a model no words to name it by.
          if (fresh !== undefined && text !== "") {
            yield* FiberMap.run(
              titles,
              threadId,
              titled(thread, text, fresh.agent, fresh.install).pipe(
                Effect.catchCause(Effect.logError),
              ),
            );
          }

          return thread;
        }),
      );
    });

    const startRun = Effect.fn("Threads.startRun")(function* (schedule: Schedule, run: Run) {
      const { agentId, projectId, title } = schedule;
      const uuid = uuidOf(run.id);
      const threadId = ThreadId.fromUuid(uuid);

      // Uninterruptible, so a stop leaves no thread without its message; a crash can, and the next start sends it.
      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const stored = yield* Effect.option(store.get(threadId));

          const thread = Option.isSome(stored)
            ? stored.value
            : (yield* started(
                {
                  agentId,
                  title,
                  scheduleId: schedule.id,
                  ...(projectId !== undefined && { projectId }),
                },
                threadId,
                "you",
                run.by === "you" ? Actor.cases.You.make({}) : Actor.cases.Schedule.make({}),
              )).thread;

          const isAsked = Array.isReadonlyArrayNonEmpty(
            yield* store.history(threadId).pipe(Effect.orDie),
          );

          if (!isAsked) {
            const context = ProjectContext.forRun(yield* contextOf(thread), schedule, {
              dueAt: run.dueAt,
              now: yield* DateTime.now,
            });

            yield* send(thread, {
              id: MessageId.fromUuid(uuid),
              author: Author.cases.Schedule.make({}),
              trigger: Trigger.cases.Schedule.make({}),
              parts: [context, { type: "text", text: schedule.ask }],
            }).pipe(Effect.orDie);
          }

          return thread;
        }),
      ).pipe(Effect.catchTag("ProjectNotFound", Effect.die));
    });

    return Service.of({
      start,
      startWith,
      startRun,
      post,
      stop,
      tryAgain,
      rename: Effect.fn("Threads.rename")(function* (threadId: ThreadId, title: string) {
        const renamed = yield* store.rename(threadId, title, yield* DateTime.now, {
          activityId: ActivityId.fromUuid(yield* random.uuidV7()),
          actor: Actor.cases.You.make({}),
        });

        yield* changed(threadId);

        return renamed;
      }),
      get: store.get,
      list: store.list,
      failed: store.failed,
      tools: Effect.fn("Threads.tools")(function* (agentId: AgentId) {
        const { agent } = yield* agents.get(agentId);
        const install = yield* settings.current;

        const listed = yield* listedUnder(install);
        const policy = { rules: agent.rules, install: install.rules, outside: false };

        return {
          tools: yield* steps.tools(policy, listed),
          connections: Record.fromEntries(
            Array.flatMap(listed, ({ source: { name } }) =>
              name === ownTools ? [] : [[name, connectionRuleOf(policy, name)] as const],
            ),
          ),
          warnings: install.warnings,
        };
      }),
      toolProblems: Effect.fn("Threads.toolProblems")(function* (agentId: AgentId) {
        const { agent } = yield* agents.get(agentId);
        const install = yield* settings.current;
        const listed = yield* listedUnder(install);

        return ToolSource.problemsFor(listed, { rules: agent.rules, install: install.rules });
      }),
      history: store.history,
      conversation: read,
      follow: Stream.zipLatestWith(
        // A turn's status moves its thread's revision, so what works is read once for each change, not for each draft.
        SubscriptionRef.changes(revisions).pipe(
          Stream.mapEffect((revisions) =>
            Effect.map(working, (working) => ({ revisions, working })),
          ),
        ),
        SubscriptionRef.changes(drafts),
        (changed, drafts) => ({ run: thisRun, ...changed, drafts }),
      ),
    });
  }),
);

export * as Threads from "./threads.ts";
