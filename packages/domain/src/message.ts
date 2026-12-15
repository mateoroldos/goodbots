import { Array, Schema } from "effect";
import { AgentId } from "./agent.ts";
import { PrefixedId } from "./id.ts";
import { ThreadId } from "./thread.ts";
import { TurnId } from "./turn.ts";

export const MessageId = PrefixedId("msg", "MessageId");

export type MessageId = typeof MessageId.Type;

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
});

/** One piece of a message, shaped like effect/ai's prompt parts so tool calls and results join as new cases. */
export const Part = Schema.Union([TextPart]);

export type Part = typeof Part.Type;

/** One message in a thread; its UUIDv7 id orders it within the thread. */
export const Message = Schema.Struct({
  id: MessageId,
  threadId: ThreadId,
  /** The turn your message started, or the turn that wrote the agent's. */
  turnId: TurnId,
  author: Author,
  parts: Schema.Array(Part),
  createdAt: Schema.DateTimeUtcFromString,
});

export type Message = typeof Message.Type;

/** A message id names one message: this id was sent before with another thread, author or text. */
export class MessageIdTaken extends Schema.TaggedError<
  MessageIdTaken,
  { readonly brand: unique symbol }
>()("MessageIdTaken", { messageId: MessageId }, { httpApiStatus: 422 }) {}

/** A message's text parts, joined. */
export const textOf = (message: Message) =>
  Array.join(
    Array.map(message.parts, ({ text }) => text),
    "",
  );
