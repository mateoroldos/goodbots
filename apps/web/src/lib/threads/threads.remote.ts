import { resolve } from "$app/paths";
import { command, form, getRequestEvent, query } from "$app/server";
import { ActivityLog } from "@goodbots/core/activity-log";
import { Agents } from "@goodbots/core/agents";
import { ChannelBot } from "@goodbots/core/channel-bot";
import { Connections } from "@goodbots/core/connections";
import { ModelCheck } from "@goodbots/core/model-check";
import { Files } from "@goodbots/core/files";
import { Projects } from "@goodbots/core/projects";
import { ScheduleClock } from "@goodbots/core/schedule-clock";
import { Schedules } from "@goodbots/core/schedules";
import { Threads } from "@goodbots/core/threads";
import { BotState } from "@goodbots/domain/channel";
import { FirstMessage, MessageId } from "@goodbots/domain/message";
import { unfinishedStatuses } from "@goodbots/domain/turn";
import { ThreadId } from "@goodbots/domain/thread";
import { error, invalid, redirect } from "@sveltejs/kit";
import { Array, DateTime, Effect, Match, Option, Schema, Stream, absurd } from "effect";
import { callDoing } from "#lib/tools/call-view.ts";
import { threadOutside } from "#lib/outside/outside-view.ts";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { readable } from "#lib/text/agent-text.ts";
import { callDetailOf } from "#lib/threads/call-detail.ts";
import { linesOf } from "#lib/threads/lines.ts";
import { endingWithoutModel, needsModel } from "#lib/threads/needs-model.ts";
import { isSomething, sent } from "#lib/threads/written.ts";

/**
 * Your threads, newest first, each with its agent's id, its project's, if it has one, when it started, and whether its
 * agent couldn't finish the last time.
 */
export const listThreads = query(() =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const failed = new Set(yield* threads.failed);

      return Array.map(
        yield* threads.list,
        ({ id, title, named, agentId, projectId, createdAt }) => ({
          id,
          title,
          // Its first message, cut: not a name anyone gave it yet.
          isUnnamed: named === "message",
          agentId,
          projectId,
          startedAt: DateTime.formatIso(createdAt),
          hasFailed: failed.has(id),
        }),
      );
    }),
  ),
);

/** What an agent is writing: the turn it answers, the reply so far, and what it does meanwhile, when a tool runs. */
export interface Draft {
  readonly turnId: string;
  readonly text: string;
  readonly doing: string | undefined;
}

/**
 * A thread's title, its project, the schedule it is a run of, its agent's name, or its id once no file has it, its lines, the text from outside
 * goodbots it holds, whether its last message got no answer for want of a model, whether a turn is
 * unfinished, which you can stop, and the revision it was read at. A page reads it again once `followInstall` shows a
 * later revision.
 */
export const conversation = query(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const agents = yield* Agents.Service;

      const current = yield* threads.conversation(threadId);
      const all = yield* Projects.Service.use((projects) => projects.list);
      const project = all.find(({ id }) => id === current.thread.projectId);

      const setUp = yield* ModelCheck.Service.use((check) => check.setUp);

      const agent = yield* agents.get(current.thread.agentId).pipe(
        Effect.map(({ agent }) => ({
          name: agent.name,
          isGone: false,
          hasOwnModel: agent.model !== undefined,
        })),
        Effect.orElseSucceed(() => ({
          name: current.thread.agentId,
          isGone: true,
          hasOwnModel: false,
        })),
      );

      const { scheduleId } = current.thread;

      const schedule =
        scheduleId &&
        (yield* Schedules.Service.use((schedules) => schedules.get(scheduleId)).pipe(
          Effect.map(({ id, title }) => ({ id, title: readable(title) })),
          Effect.orDie,
        ));

      const files = yield* Files.Service.use((files) => files.sentIn(threadId));
      const lines = linesOf(current, project, new Set(Array.map(files, ({ id }) => id)));

      const isWithoutModel =
        !agent.isGone &&
        needsModel({
          turns: current.turns,
          hasOwnModel: agent.hasOwnModel,
          isSetUp: Option.isSome(setUp),
        });

      return {
        title: current.thread.title,
        isUnnamed: current.thread.named === "message",
        project: project && { id: project.id, title: project.title },
        schedule,
        agent: agent.name,
        agentId: current.thread.agentId,
        agentIsGone: agent.isGone,
        lines: isWithoutModel ? endingWithoutModel(lines, agent.name) : lines,
        outside: threadOutside(agent.name, current),
        needsModel: isWithoutModel,
        hasFiles: files.length > 0,
        working: Array.some(current.turns, ({ status }) =>
          Array.contains(unfinishedStatuses, status),
        ),
        revision: current.revision,
      };
    }),
    () => error(404, "This thread doesn't exist."),
  ),
);

/** A call of a thread, whole: what its tool was given, and what it said. */
export const callDetail = query(
  Schema.toStandardSchemaV1(Schema.Struct({ threadId: ThreadId, callId: Schema.String })),
  ({ threadId, callId }) =>
    CoreRuntime.run(
      Threads.Service.use((threads) => threads.history(threadId)).pipe(
        Effect.flatMap((messages) => Effect.fromOption(callDetailOf(messages, callId))),
      ),
      () => error(404, "This call doesn't exist."),
    ),
);

/**
 * What changed in this run of goodbots, kept current while a page is open: every thread's revision, the reply each
 * agent is writing with what it does meanwhile, the threads whose agent is at work, how many changes with activity were
 * written, the agents' files that are broken, how many times goodbots tried a connection, how its bot in Telegram stands, and how many times
 * the dates of schedules came to something. It takes no argument, so a
 * tab holds one connection for it, opened by the layout: Kit closes a live query's connection only once the browser
 * collects it, and the browser allows six per address. Sent at most every 100ms.
 */
export const followInstall = query.live(() =>
  CoreRuntime.live(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const log = yield* ActivityLog.Service;
      const agents = yield* Agents.Service;
      const connections = yield* Connections.Service;
      const bot = yield* ChannelBot.Service;
      const clock = yield* ScheduleClock.Service;

      return Stream.zipLatestAll(
        threads.follow,
        log.follow,
        agents.followBroken,
        connections.follow,
        bot.follow,
        clock.follow,
      );
    }).pipe(
      Stream.unwrap,
      Stream.buffer({ capacity: 1, strategy: "sliding" }),
      Stream.throttle({ cost: () => 1, units: 1, duration: "100 millis" }),
      Stream.map(([{ run, revisions, drafts, working }, activity, broken, tries, bot, dates]) => ({
        run,
        revisions: Object.fromEntries(revisions),
        // The first call running names what the agent does.
        drafts: Object.fromEntries(
          Array.map(
            [...drafts],
            ([
              threadId,
              {
                turnId,
                text,
                calls: [first],
              },
            ]): [string, Draft] => [threadId, { turnId, text, doing: first && callDoing(first) }],
          ),
        ),
        working: Array.fromIterable(working),
        activity,
        broken,
        tries,
        dates,
        bot: BotState.match(bot, {
          Off: () => "off",
          Connecting: () => "connecting",
          Connected: ({ bot }) => `connected as ${bot.username}`,
          Failing: ({ why }) => why,
        }),
      })),
    ),
    absurd,
  ),
);

/**
 * Starts a thread with your first message. The writing box opens it, if you are still there; without scripts, the
 * answer does.
 */
export const startThread = form(
  Schema.toStandardSchemaV1(Schema.Struct({ ...FirstMessage.fields, ...sent }).check(isSomething)),
  (input, issue) =>
    CoreRuntime.run(
      Threads.Service.use((threads) => threads.startWith(input)),
      (failure) =>
        Match.valueTags(failure, {
          AgentNotFound: () => invalid(issue.agentId("That agent has no file goodbots can read.")),
          ProjectNotFound: () => error(404, "That project doesn't exist."),
          FileNotFound: () =>
            error(404, "A file of this message is gone. Take it off, then add it again."),
          MessageIdTaken: () => error(422, "This message's id belongs to another message."),
        }),
    ).then(({ id: threadId }) =>
      listThreads()
        .refresh()
        .then(() =>
          getRequestEvent().isRemoteRequest
            ? { threadId }
            : redirect(303, resolve("/threads/[threadId]", { threadId })),
        ),
    ),
);

/** Sends your message, and shows it with the turn it starts. A schedule's run joins your threads with it. */
export const sendMessage = form(
  Schema.toStandardSchemaV1(
    Schema.Struct({ threadId: ThreadId, messageId: MessageId, ...sent }).check(isSomething),
  ),
  ({ threadId, messageId, text, files }, issue) =>
    CoreRuntime.run(
      Threads.Service.use((threads) =>
        Effect.asVoid(threads.post(threadId, messageId, text, files)),
      ),
      (failure) =>
        Match.valueTags(failure, {
          ThreadNotFound: () => error(404, "This thread doesn't exist."),
          AgentNotFound: () =>
            invalid(issue.text("This thread's agent has no file goodbots can read.")),
          MessageIdTaken: () => error(422, "This message's id belongs to another message."),
          FileNotFound: () =>
            error(404, "A file of this message is gone. Take it off, then add it again."),
        }),
    ).then(() => Promise.all([conversation(threadId).refresh(), listThreads().refresh()])),
);

/** Has the thread's agent answer your last message after all, and answers whether it does: not once it wrote something. */
export const tryAgain = command(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.tryAgain(threadId)),
    () => error(404, "This thread doesn't exist."),
  ).then((isAnswering) =>
    conversation(threadId)
      .refresh()
      .then(() => isAnswering),
  ),
);

/** Gives the thread the title you wrote. */
export const renameThread = form(
  Schema.toStandardSchemaV1(Schema.Struct({ threadId: ThreadId, title: Schema.String })),
  ({ threadId, title }, issue) => {
    // As typed, spaces around it and all: a title has none.
    const trimmed = title.trim();

    if (trimmed === "") {
      invalid(issue.title("Write a title."));
    }

    return CoreRuntime.run(
      Threads.Service.use((threads) => threads.rename(threadId, trimmed)),
      () => error(404, "This thread doesn't exist."),
    ).then(() => Promise.all([conversation(threadId).refresh(), listThreads().refresh()]));
  },
);

/** Stops what the thread's agent is doing: the turn running and the ones queued behind it. */
export const stopThread = command(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.stop(threadId)),
    () => error(404, "This thread doesn't exist."),
  ).then(() => conversation(threadId).refresh()),
);
