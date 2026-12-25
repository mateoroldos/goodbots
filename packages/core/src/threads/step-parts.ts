import { Array, Option, Result, String, Struct } from "effect";
import type { Steps } from "../steps/steps.ts";
import { ToolRules } from "../tools/tool-rules.ts";
import { StepPrompt } from "./step-prompt.ts";

/** What a call answers when its tool didn't run: on the last step, or when the tool gives no result here. */
const unanswered = (last: boolean) =>
  last ? "Tools are disabled on the last step." : "This tool gave no result.";

/** The result of a call whose tool didn't run, which `text` says why. */
const unrun = (id: string, name: string, text: string) => ({
  type: "tool-result" as const,
  id,
  name,
  isFailure: true,
  result: text,
});

/** The calls a step's model made for goodbots to run, as they're stored. */
const callsOf = (parts: ReadonlyArray<Steps.Part>) =>
  Array.filterMap(parts, (part) =>
    part.type === "tool-call" && !part.providerExecuted
      ? Result.succeed({
          type: "tool-call" as const,
          id: part.id,
          name: part.name,
          params: part.params,
        })
      : Result.failVoid,
  );

/** The results of the calls goodbots ran in a step, as they're stored. */
const resultsOf = (parts: ReadonlyArray<Steps.Part>) =>
  Array.filterMap(parts, (part) =>
    part.type === "tool-result" && !part.providerExecuted && !part.preliminary
      ? Result.succeed({
          type: "tool-result" as const,
          id: part.id,
          name: part.name,
          isFailure: part.isFailure,
          result: part.encodedResult,
          ...Struct.pick(part, ["readOutside"]),
        })
      : Result.failVoid,
  );

/** The ids of the calls a step's rules held back. */
const heldIn = (parts: ReadonlyArray<Steps.Part>) =>
  new Set(
    Array.filterMap(parts, (part) =>
      part.type === "tool-approval-request" ? Result.succeed(part.toolCallId) : Result.failVoid,
    ),
  );

/** The parts that say what a step called, what ran, and what waited on you. */
const callParts: ReadonlySet<string> = new Set([
  "tool-call",
  "tool-result",
  "tool-approval-request",
]);

/** Whether `part` says what a step called, what ran, or what waited on you. */
export const tellsCalls = (part: Steps.Part) => callParts.has(part.type);

/**
 * What a finished step's parts store and ask: the text the model wrote, its calls, their results, the calls asked
 * of you, and the tokens counted. A call its step ruled `never` is refused, not asked. A step cut by the model's limit
 * after it wrote a call has its text whole, and Effect answered the call that may be cut without running it.
 */
export const settle = (parts: ReadonlyArray<Steps.Part>, { last }: { readonly last: boolean }) => {
  const text = String.trim(
    Array.join(
      Array.filterMap(parts, (part) =>
        part.type === "text-delta" ? Result.succeed(part.delta) : Result.failVoid,
      ),
      "",
    ),
  );

  const calls = callsOf(parts);
  const results = resultsOf(parts);
  const held = heldIn(parts);

  // What a call the rules never allow answers, by the call's id.
  const refused = new Map(
    Array.filterMap(parts, (part) =>
      part.type === "tool-call" && part.ruling?.rule === "never"
        ? Result.succeed([part.id, ToolRules.refusal(part.ruling)] as const)
        : Result.failVoid,
    ),
  );

  // Calls the rules held back: refused at once when they never allow the tool, else asked of you.
  const asked = Array.filterMap(parts, (part) =>
    part.type === "tool-call" &&
    !part.providerExecuted &&
    held.has(part.id) &&
    !refused.has(part.id)
      ? Result.succeed(Struct.pick(part, ["id", "name", "params", "ruling"]))
      : Result.failVoid,
  );

  // Every call but an asked one has a result, so the next prompt pairs each with its answer.
  const answered = [
    ...results,
    ...Array.filterMap(calls, ({ id, name }) =>
      Array.some(results, (result) => result.id === id) ||
      Array.some(asked, (call) => call.id === id)
        ? Result.failVoid
        : Result.succeed(
            unrun(id, name, (held.has(id) ? refused.get(id) : undefined) ?? unanswered(last)),
          ),
    ),
  ];

  const finish = Array.findFirst(parts, (part) => part.type === "finish");
  const isCut = calls.length === 0 && Option.exists(finish, ({ reason }) => reason === "length");

  const usage = finish.pipe(
    Option.map(({ usage }) => ({
      inputTokens: usage.inputTokens.total ?? 0,
      outputTokens: usage.outputTokens.total ?? 0,
    })),
  );

  return { text, isCut, calls, answered, asked, usage };
};

/**
 * What a step cut short stores: the `text` you saw it write, and its calls, so the next model, or the next turn,
 * doesn't run them again: each call with its result, or, without one, that it may have run; on the last step, where
 * tools don't run, that it didn't. Calls that waited on you never ran, so they go.
 */
export const cutShort = (text: string, parts: ReadonlyArray<Steps.Part>, last: boolean) => {
  const written = String.trim(text);
  const held = heldIn(parts);
  const calls = Array.filter(callsOf(parts), ({ id }) => !held.has(id));
  const results = resultsOf(parts);

  const answered = Array.map(calls, ({ id, name }) =>
    Option.getOrElse(
      Array.findFirst(results, (result) => result.id === id),
      () => unrun(id, name, last ? unanswered(true) : StepPrompt.stopped),
    ),
  );

  return [
    ...(written === "" ? [] : [{ type: "text" as const, text: written }]),
    ...calls,
    ...answered,
  ];
};

export * as StepParts from "./step-parts.ts";
