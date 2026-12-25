import { Array, Option, Result, Schema } from "effect";
import { AgentId } from "./agent.ts";
import { PrefixedId } from "./id.ts";
import { ProjectId } from "./project.ts";
import { Text } from "./text.ts";
import { ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";

export const MessageId = PrefixedId("msg", "MessageId");

export type MessageId = typeof MessageId.Type;

/** The one name of a call in a thread: its model's id for it can come again in a later step, as some providers count. */
export const callIdIn = (step: MessageId, id: string) => `${step}/${id}`;

/** Who wrote a message: you, or one of your agents. */
export const Author = Schema.TaggedUnion({
  You: {},
  Agent: { agentId: AgentId },
});

export type Author = typeof Author.Type;

/** Plain text. */
export const TextPart = Schema.Struct({
  type: Schema.Literal("text"),
  text: Schema.String,
  /** Present when the model reached its limit for one reply here, so the rest is missing. */
  isCut: Schema.optionalKey(Schema.Literal(true)),
});

/** The agent asks for a tool by name. `id` pairs the call with its result. */
export const ToolCallPart = Schema.Struct({
  type: Schema.Literal("tool-call"),
  id: Schema.String,
  name: Schema.String,
  params: Schema.Unknown,
});

export type ToolCallPart = typeof ToolCallPart.Type;

/** What a tool answered, or why it failed, whole: the agent may read a long one cut. */
export const ToolResultPart = Schema.Struct({
  type: Schema.Literal("tool-result"),
  id: Schema.String,
  name: Schema.String,
  isFailure: Schema.Boolean,
  result: Schema.Unknown,
  /** Present when the tool read outside goodbots, so the result can hold text anyone wrote. */
  readOutside: Schema.optionalKey(Schema.Literal(true)),
});

export type ToolResultPart = typeof ToolResultPart.Type;

/**
 * The thread before `keptFrom`, summarised, so a model reads the summary and the messages from `keptFrom` on instead
 * of the whole thread. The messages it stands for stay stored.
 */
export const SummaryPart = Schema.Struct({
  type: Schema.Literal("summary"),
  text: Schema.String,
  keptFrom: MessageId,
});

export type SummaryPart = typeof SummaryPart.Type;

/**
 * What goodbots told the agent about the thread's project with your message, as it stood when you sent it: the
 * exact text, so the thread can show what the agent read.
 */
export const ContextPart = Schema.Struct({
  type: Schema.Literal("context"),
  text: Schema.String,
});

export type ContextPart = typeof ContextPart.Type;

/**
 * One piece of a message, shaped like effect/ai's prompt parts, but for a summary and a context. A step's tool
 * results stay with its calls.
 */
export const Part = Schema.Union([
  TextPart,
  ToolCallPart,
  ToolResultPart,
  SummaryPart,
  ContextPart,
]);

export type Part = typeof Part.Type;

/** Tokens one model step read and wrote, as its provider counted them. */
export const Usage = Schema.Struct({
  inputTokens: Schema.Int,
  outputTokens: Schema.Int,
});

export type Usage = typeof Usage.Type;

/** One message in a thread: yours, or one step of an agent's turn. The time it was stored orders it. */
export const Message = Schema.Struct({
  id: MessageId,
  threadId: ThreadId,
  /** The turn your message started, or the turn that wrote the agent's. */
  turnId: TurnId,
  author: Author,
  parts: Schema.Array(Part),
  /** What the step cost; an agent's messages only. */
  usage: Schema.optionalKey(Usage),
  createdAt: Schema.DateTimeUtcFromString,
});

export type Message = typeof Message.Type;

/** What you send to start a thread: its agent, and your first message. */
export const FirstMessage = Schema.Struct({
  agentId: AgentId,
  projectId: Schema.optionalKey(ProjectId),
  messageId: MessageId,
  text: Text,
});

export type FirstMessage = typeof FirstMessage.Type;

/** A message id names one message: this id was sent before with another thread, author or text. */
export class MessageIdTaken extends Schema.TaggedError<
  MessageIdTaken,
  { readonly brand: unique symbol }
>()("MessageIdTaken", { messageId: MessageId }, { httpApiStatus: 422 }) {}

/**
 * Whether a thread has read text from outside goodbots, which can carry someone else's instructions. Takes its whole
 * history as stored: a thread never loses this mark, as a summary carries on what the text said.
 */
export const readOutside = (history: ReadonlyArray<Message>) =>
  Array.some(history, ({ parts }) =>
    Array.some(parts, (part) => part.type === "tool-result" && part.readOutside === true),
  );

/** A message's text parts, joined. */
export const textOf = (message: Message) =>
  Array.join(
    Array.filterMap(message.parts, (part) =>
      part.type === "text" ? Result.succeed(part.text) : Result.failVoid,
    ),
    "",
  );

/** The context a message came with, if any. */
export const contextOf = (message: Message) =>
  Array.findFirst(message.parts, (part): part is ContextPart => part.type === "context").pipe(
    Option.map(({ text }) => text),
  );
