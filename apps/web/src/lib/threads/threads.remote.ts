import { resolve } from "$app/paths";
import { command, form, query } from "$app/server";
import { Agents } from "@goodbots/core/agents";
import { Threads } from "@goodbots/core/threads";
import { Author, textOf } from "@goodbots/domain/message";
import { Text } from "@goodbots/domain/text";
import { StartThread, ThreadId, ThreadNotFound } from "@goodbots/domain/thread";
import { error, invalid, redirect } from "@sveltejs/kit";
import { Array, Effect, Match, Option, Predicate, Schema } from "effect";
import { CoreRuntime } from "#lib/server/runtime.ts";
import { Sent } from "./sent.ts";

/** Your threads, newest first. */
export const listThreads = query(() =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.list).pipe(
      Effect.map(Array.map(({ id, title }) => ({ id, title }))),
    ),
  ),
);

/** The agents you can start a thread with. */
export const listAgents = query(() =>
  CoreRuntime.run(
    Agents.Service.use((agents) => agents.list).pipe(
      Effect.map(Array.map(({ id, name }) => ({ id, name }))),
    ),
  ),
);

/** One message as the page shows it. */
export interface Line {
  readonly id: string;
  readonly yours: boolean;
  readonly text: string;
}

/** A thread's title, its agent's name and its messages, oldest first. */
export const conversation = query(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Effect.gen(function* () {
      const threads = yield* Threads.Service;
      const agents = yield* Agents.Service;

      const thread = yield* threads.list.pipe(
        Effect.map(Array.findFirst(({ id }) => id === threadId)),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(new ThreadNotFound({ threadId })),
            onSome: Effect.succeed,
          }),
        ),
      );

      const agent = yield* agents.get(thread.agentId).pipe(
        Effect.map(({ agent }) => agent.name),
        Effect.orElseSucceed(() => "Its agent"),
      );

      const messages = yield* threads.history(threadId);

      return {
        title: thread.title,
        agent,
        lines: Array.map(messages, (message): Line => ({
          id: message.id,
          yours: Author.guards.You(message.author),
          text: textOf(message),
        })),
      };
    }),
    () => error(404, "This thread doesn't exist."),
  ),
);

/** Starts a thread and opens it. */
export const startThread = form(Schema.toStandardSchemaV1(StartThread), (input, issue) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.start(input)),
    (failure) =>
      Match.valueTags(failure, {
        AgentNotFound: () =>
          invalid(issue.agentId("That agent's file is gone from the workspace.")),
        ProjectNotFound: () => error(404, "That project doesn't exist."),
      }),
  ).then((thread) =>
    listThreads()
      .refresh()
      .then(() => redirect(303, resolve("/threads/[threadId]", { threadId: thread.id }))),
  ),
);

const unanswered = (problem: string) => Sent.cases.Unanswered.make({ problem });

/** Sends your message and waits for the agent's reply; the conversation comes back with the response. */
export const sendMessage = form(
  Schema.toStandardSchemaV1(Schema.Struct({ threadId: ThreadId, text: Text })),
  ({ threadId, text }) =>
    CoreRuntime.run(
      Threads.Service.use((threads) => threads.send(threadId, text)).pipe(
        Effect.as(Sent.cases.Answered.make({})),
      ),
      (failure) =>
        Match.valueTags(failure, {
          ThreadNotFound: () => error(404, "This thread doesn't exist."),
          AgentNotFound: () => unanswered("This thread's agent is gone from the workspace."),
          "Threads.TurnFailed": ({ reason }) =>
            unanswered(
              Predicate.isTagged(reason, "AuthenticationError")
                ? "The model rejected goodbots' key. Set ANTHROPIC_API_KEY and restart goodbots."
                : "The model couldn't answer. Send it again.",
            ),
          "Threads.EmptyReply": () => unanswered("The agent answered with nothing. Send it again."),
          "Threads.TurnStopped": () => Sent.cases.Stopped.make({}),
        }),
    ).then((sent) =>
      conversation(threadId)
        .refresh()
        .then(() => sent),
    ),
);

/** Stops what the thread's agent is doing: the turn running and the ones queued behind it. */
export const stopThread = command(Schema.toStandardSchemaV1(ThreadId), (threadId) =>
  CoreRuntime.run(
    Threads.Service.use((threads) => threads.stop(threadId)),
    () => error(404, "This thread doesn't exist."),
  ),
);
