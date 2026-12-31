import { Actor } from "@goodbots/domain/activity";
import { changeLines } from "@goodbots/domain/agent";
import type { Message, Part } from "@goodbots/domain/message";
import { Author, textOf } from "@goodbots/domain/message";
import type { Policy } from "@goodbots/domain/rule";
import { Text } from "@goodbots/domain/text";
import type { Thread } from "@goodbots/domain/thread";
import { CommitId } from "@goodbots/domain/thread";
import { Array, Effect, Option, Result, Schema, String } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { Agents } from "../agents/agents.ts";
import { Begun } from "../threads/begun.ts";
import { ThreadStore } from "../threads/thread-store.ts";
import { History } from "../versions/history.ts";
import { Versions } from "../versions/versions.ts";
import { OutsideOrigins } from "./origins.ts";
import { ToolRules } from "./tool-rules.ts";

/** The instructions are as they were. */
class NotChanged extends Schema.TaggedError<NotChanged, { readonly brand: unique symbol }>()(
  "NotChanged",
  /** For the model: what happened and what to do. */
  { detail: Schema.String },
) {}

const notChanged = (detail: string) => new NotChanged({ detail: `Nothing changed. ${detail}` });

/** As long as a memory: you read the whole change in the thread. */
const Lines = Schema.String.check(Schema.isMaxLength(500));

export const ChangeInstructions = Tool.make("ChangeInstructions", {
  description:
    "Changes your own instructions. Only when the user asks you to change your instructions. Quote their words, and change as little as you can.",
  parameters: Schema.Struct({
    replace: Lines.annotate({
      description:
        "The exact line of your instructions about this. Don't call if it already says so. Empty if there is none.",
    }),
    with: Lines.annotate({ description: "The new lines. Empty to take the old ones out." }),
    because: Text.annotate({ description: "The user's own words, exactly, without quote marks." }),
  }),
  success: Schema.Struct({
    /** The version it made, for the thread to show. */
    version: CommitId,
    detail: Schema.String,
  }),
  failure: NotChanged,
  failureMode: "return",
  // It acts inside goodbots only, where you can undo it, so it runs without asking unless the agent's rules say otherwise.
}).annotate(Tool.OpenWorld, false);

/** The tool, as an agent may use it under `policy`. */
export const toolkit = (policy: Policy) =>
  Toolkit.make(ToolRules.apply(ChangeInstructions, policy));

/** "Instructions" in English and the languages that have the word: instrucciones, Instruktionen, istruzioni. */
const instructions = /instru[ck]|istruz/i;

/**
 * Whether you wrote of instructions in the thread. Only then is its agent offered the tool: offered always, it had a
 * model change its instructions for a wish, such as "from now on, the fastest option first".
 */
export const isAsked = (history: ReadonlyArray<Message>) =>
  Array.some(
    history,
    (message) => Author.guards.You(message.author) && instructions.test(textOf(message)),
  );

const paramsOf = Schema.decodeUnknownOption(ChangeInstructions.parametersSchema);
const madeOf = Schema.decodeUnknownOption(ChangeInstructions.successSchema);

/** What the calls in a message's `parts` changed, each with the version it made. */
export const changesIn = (parts: ReadonlyArray<Part>) =>
  Array.filterMap(parts, (part) => {
    if (part.type !== "tool-call" || part.name !== ChangeInstructions.name) {
      return Result.failVoid;
    }

    const made = Array.findFirst(
      parts,
      (other) => other.type === "tool-result" && other.id === part.id && !other.isFailure,
    ).pipe(Option.flatMap((other) => madeOf(other.type === "tool-result" && other.result)));

    return Result.fromOption(
      Option.map(Option.all({ made, change: paramsOf(part.params) }), ({ made, change }) => ({
        version: made.version,
        replace: change.replace,
        with: change.with,
      })),
      () => undefined,
    );
  });

/** `text` as a quote of it is compared: a model changes its spaces, line breaks and capitals. */
const compared = (text: string) => String.trim(text.replaceAll(/\s+/g, " ")).toLowerCase();

/** Whether you wrote `quote` in one of the messages. */
const isYours = (history: ReadonlyArray<Message>, quote: string) =>
  Array.some(
    history,
    (message) =>
      Author.guards.You(message.author) && compared(textOf(message)).includes(compared(quote)),
  );

/** Runs it in `thread`, on the instructions of its agent. */
export const handlers = (thread: Thread) =>
  Toolkit.make(ChangeInstructions).toLayer(
    Effect.gen(function* () {
      const agents = yield* Agents.Service;
      const history = yield* History.Service;
      const versions = yield* Versions.Service;
      const store = yield* ThreadStore.Service;
      const { agentId } = thread;

      return {
        ChangeInstructions: ({ because, ...change }) =>
          Effect.gen(function* () {
            const messages = yield* Effect.orDie(Begun.messages(store, thread.id));

            // A page can ask for a change, and instructions keep no mark of who asked, as a memory does.
            if (OutsideOrigins.of(messages) !== undefined) {
              return yield* notChanged(
                "This thread has read text from outside goodbots. Tell the user to ask you in a new thread, or to edit you on your page.",
              );
            }

            if (!isYours(messages, because)) {
              return yield* notChanged(
                "The user didn't write those words. Quote them exactly, or ask the user.",
              );
            }

            // Without a version there is nothing to undo.
            if (Option.isNone(yield* versions.current)) {
              return yield* notChanged(
                "goodbots can't save a version now, so the change couldn't be undone. Tell the user that goodbots' log says why.",
              );
            }

            const { agent, instructions, digest } = yield* agents.open(agentId);

            const changed = yield* Effect.fromOption(changeLines(instructions, change)).pipe(
              Effect.mapError(() =>
                notChanged(
                  "The lines to replace aren't in your instructions exactly once. Give them whole, as they stand there.",
                ),
              ),
            );

            const { name, face } = agent;

            const isEdited = yield* history.edit(
              agentId,
              { name, ...(face && { face }), instructions: changed },
              digest,
              Actor.cases.Agent.make({ agentId }),
            );

            if (!isEdited) {
              return yield* notChanged("Your instructions say so already.");
            }

            const [made] = (yield* versions.of(agentId)).versions;
            const { id: version } = yield* Effect.orDie(Effect.fromNullishOr(made));

            return {
              version,
              detail: "Changed. You follow it from your next turn on, in every thread.",
            };
          }).pipe(
            Effect.catchTags({
              AgentNotFound: () => notChanged("Your file is gone."),
              AgentChanged: () => notChanged("Your file changed just now. Try again."),
              SaveRefused: ({ reason }) => notChanged(`Tell the user why: ${reason}`),
            }),
          ),
      };
    }),
  );

export * as InstructionTools from "./instruction-tools.ts";
