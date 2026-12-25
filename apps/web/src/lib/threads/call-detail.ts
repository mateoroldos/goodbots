import { ToolSource } from "@goodbots/core/tool-source";
import type { Message } from "@goodbots/domain/message";
import { callIdIn } from "@goodbots/domain/message";
import { Array, Result } from "effect";
import { exact, readable, startOf } from "#lib/text/agent-text.ts";
import type { Field } from "#lib/tools/params.ts";
import { jsonOf, restOf } from "#lib/tools/params.ts";

/** A call whole: its tool's exact name, what it was given, and what came back, if anything did. */
export interface CallDetail {
  readonly name: string;
  readonly input: ReadonlyArray<Field>;
  /** A stranger's text: render it as text, never as Markdown, HTML or a link. */
  readonly said: { readonly text: string; readonly isCut: boolean } | undefined;
}

/** The most characters of what came back that a page lays out: a tool may answer with a million. */
const saidChars = 50_000;

/** The call its thread names `callId`, if `messages` hold it. */
export const callDetailOf = (messages: ReadonlyArray<Message>, callId: string) =>
  Array.head(
    Array.flatMap(messages, ({ id, parts }) =>
      Array.filterMap(parts, (part) => {
        if (part.type !== "tool-call" || callIdIn(id, part.id) !== callId) {
          return Result.failVoid;
        }

        const result = parts.find((other) => other.type === "tool-result" && other.id === part.id);
        const said = result?.type === "tool-result" ? ToolSource.said(result.result) : undefined;

        return Result.succeed<CallDetail>({
          name: exact(part.name),
          input: restOf(jsonOf(part.params)),
          // goodbots answers in a tool's place when the call didn't run: nothing came back.
          said:
            said?.by === "tool"
              ? {
                  text: readable(startOf(said.text, saidChars)),
                  isCut: said.text.length > saidChars,
                }
              : undefined,
        });
      }),
    ),
  );
