import { Author, contextOf, textOf } from "@goodbots/domain/message";
import type { Message } from "@goodbots/domain/message";
import { Array, Option, Result } from "effect";
import { Prompt } from "effect/ai";
import { ProjectContext } from "./project-context.ts";
import { Summary } from "./summary.ts";

/** What a call answers when its turn stopped before it had a result: waiting on you, or running when goodbots stopped. */
export const stopped =
  "The turn stopped before this call had a result: it may not have run, or it may have. Check before you repeat it.";

/** Before what a schedule asks, in goodbots' own words. */
const scheduled =
  "goodbots started this thread for a schedule, and nobody is watching it. Do what it asks without waiting for an answer. End with what you found or did, short enough to read at a glance.";

/** A message's text as the model reads it, after what goodbots told the agent with it. */
const told = (entry: Message, ...before: ReadonlyArray<string>) =>
  Array.join(
    [
      ...Array.map(Option.toArray(contextOf(entry)), ProjectContext.block),
      ...before,
      textOf(entry),
    ],
    "\n\n",
  );

/** A message as the model reads it. Each step of the agent's goes back as the model wrote it, its tool results after it. */
const messagesOf = (entry: Message): ReadonlyArray<Prompt.MessageEncoded> =>
  Author.match(entry.author, {
    You: (): ReadonlyArray<Prompt.MessageEncoded> => [{ role: "user", content: told(entry) }],
    Schedule: (): ReadonlyArray<Prompt.MessageEncoded> => [
      { role: "user", content: told(entry, scheduled) },
    ],
    Agent: (): ReadonlyArray<Prompt.MessageEncoded> => {
      const answered = Array.filter(entry.parts, (part) => part.type === "tool-result");

      // A call left without a result, in a turn that stopped, may or may not have run; providers want each call answered.
      const results = [
        ...answered,
        ...Array.filterMap(entry.parts, (part) =>
          part.type === "tool-call" && !Array.some(answered, ({ id }) => id === part.id)
            ? Result.succeed({
                type: "tool-result" as const,
                id: part.id,
                name: part.name,
                isFailure: true,
                result: stopped,
              })
            : Result.failVoid,
        ),
      ];

      const step = {
        role: "assistant" as const,
        content: Array.filter(
          entry.parts,
          (part) => part.type === "text" || part.type === "tool-call",
        ),
      };

      return Array.isReadonlyArrayNonEmpty(results)
        ? [step, { role: "tool" as const, content: results }]
        : [step];
    },
  });

/**
 * The prompt for a turn's next step: the agent's instructions, then the thread. With a summary, the latest one
 * stands in for every message before the one it keeps from, and carries the latest context they came with.
 */
const promptOf = (instructions: string, history: ReadonlyArray<Message>) => {
  const { previous, rest } = Summary.unsummarised(history);
  const kept = Array.head(rest);

  const context = ProjectContext.latest(
    Array.takeWhile(history, ({ id }) => Option.isNone(kept) || id !== kept.value.id),
  );

  return Prompt.make([
    { role: "system", content: instructions },
    ...Option.match(previous, {
      onNone: (): ReadonlyArray<Prompt.MessageEncoded> => [],
      onSome: (text): ReadonlyArray<Prompt.MessageEncoded> => [
        {
          role: "user",
          content: Array.join(
            [
              `${Summary.lead}\n\n${text}`,
              ...Array.map(Option.toArray(context), ProjectContext.block),
            ],
            "\n\n",
          ),
        },
      ],
    }),
    ...Array.flatMap(rest, messagesOf),
  ]);
};

/**
 * Asked of the model on a turn's last step. Its tools stay offered, as a changed tool set costs the provider's cache;
 * a tool it calls anyway doesn't run: it answers that tools are off, and the turn ends there.
 */
const lastStep =
  "This is the last step this turn allows. Answer now without calling tools: say what you did, and what is left to do.";

/** The prompt for a turn's step: `promptOf`, and on the turn's last step the ask to answer without tools. */
export const of = (instructions: string, history: ReadonlyArray<Message>, last: boolean) => {
  const prompt = promptOf(instructions, history);

  return last ? Prompt.concat(prompt, Prompt.make(lastStep)) : prompt;
};

export * as StepPrompt from "./step-prompt.ts";
