import type { ChannelWords } from "@goodbots/core/channel-words";
import { Array, Predicate } from "effect";
import type { ApprovalWords } from "#lib/approvals/approval-words.ts";
import { readable } from "#lib/text/agent-text.ts";
import { code, item, plain, quoted } from "#lib/text/as-markdown.ts";
import type { Field, Shown } from "#lib/tools/params.ts";

/** The most characters of a value that stands beside its name. */
const besideChars = 60;

/** `value` as lines, after `label` when it has one. */
const linesOf = (value: Shown, label?: string): ReadonlyArray<string> => {
  const name = label === undefined ? [] : [`**${plain(label)}:**`];

  const beside = (text: string) => [[...name, text].join(" ")];

  const under = (lines: ReadonlyArray<string>) =>
    name.length === 0 ? lines : [...name, "", ...lines];

  switch (value.kind) {
    case "nothing":
      return beside(`_${value.text}_`);
    case "text":
      return value.text.length <= besideChars && !/[\r\n]/.test(value.text)
        ? beside(code(value.text))
        : under(quoted(value.text));
    case "json":
      return under(quoted(value.text));
    case "list":
      return under(value.items.flatMap((one) => item(linesOf(one))));
    case "fields":
      return under(value.fields.flatMap(({ label, value }) => item(linesOf(value, label))));
  }
};

const fieldOf = ({ label, value }: Field) => linesOf(value, label).join("\n");

const paragraphs = (...parts: ReadonlyArray<string | false | undefined>) =>
  Array.filter(parts, (part): part is string => Predicate.isString(part) && part !== "").join(
    "\n\n",
  );

/**
 * An approval as a channel shows it, in Markdown: all the app's own card does, but for what the call replaces. A post
 * stays as it was sent, so that could be out of date by the time you read it.
 */
export const approvalPost = ({
  who,
  asked,
  call,
  project,
  reason,
  why,
  memories,
}: ApprovalWords): ChannelWords.ApprovalText => {
  const { others, schedule, on, task, words, rest } = call;
  const asker = plain(who);

  const title = paragraphs(
    others && !others.inTitle
      ? `**${plain(call.title)}** ${code(others.name)}`
      : `**${plain(call.title)}**`,
    others?.inTitle && code(others.name),
    [
      asked.isOutside ? `${asker}, outside goodbots` : asker,
      ...(project ? [plain(readable(project.title))] : []),
    ].join(" · "),
  );

  return {
    title,
    whole: paragraphs(
      title,
      // An address is checked character by character; anything else it acts on is words.
      on && (words === undefined && schedule === undefined ? code(on) : plain(on)),
      // One line however long: as a quote it would read as what the schedule asks, which is quoted next.
      schedule && `**Schedule:** ${code(schedule)}`,
      // Which one it renames, not what it was: the post says so of nothing else.
      task && `**Task:** ${code(task)}`,
      words && quoted(words).join("\n"),
      ...rest.map(fieldOf),
      others && rest.length === 0 && "No params",
      reason && `${asker} says:\n\n${quoted(reason).join("\n")}`,
      why && plain(why),
      why &&
        memories?.says !== undefined &&
        `The memory says:\n\n${quoted(memories.says).join("\n")}`,
      !reason && !why && `${asker} didn't say why.`,
    ),
    approve: call.approve,
    decline: call.decline,
  };
};
