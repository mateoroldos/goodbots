import { assert, it } from "@effect/vitest";
import { FileContent, FileId } from "@goodbots/domain/file";
import { AgentId } from "@goodbots/domain/agent";
import type { Part } from "@goodbots/domain/message";
import { Author, Message, MessageId } from "@goodbots/domain/message";
import { ThreadId } from "@goodbots/domain/thread";
import { TurnId } from "@goodbots/domain/turn";
import { Array, DateTime, Option } from "effect";
import { ShownFiles } from "../files/shown-files.ts";
import { Summary } from "./summary.ts";

const uuid = (n: number) => `0193b2c4-5d6e-7f80-9a1b-${`${n}`.padStart(12, "0")}`;

const message = (n: number, author: Author, ...parts: ReadonlyArray<Part>) =>
  Message.make({
    id: MessageId.fromUuid(uuid(n)),
    threadId: ThreadId.fromUuid(uuid(1)),
    turnId: TurnId.fromUuid(uuid(1)),
    author,
    parts,
    createdAt: DateTime.makeUnsafe("2026-12-29T10:00:00Z"),
  });

const photo = (n: number): Part => ({
  type: "file",
  fileId: FileId.fromUuid(uuid(n)),
  name: `roof-${n}.jpg`,
  content: FileContent.cases.Picture.make({ mediaType: "image/jpeg", width: 1500, height: 1000 }),
});

/** Messages of yours with a photo each, of 2,000 tokens, every one answered. */
const photos = (count: number) =>
  Array.flatMap(Array.range(1, count), (n) => [
    message(2 * n, Author.cases.You.make({}), photo(n)),
    message(2 * n + 1, Author.cases.Agent.make({ agentId: AgentId.make("randal") }), {
      type: "text",
      text: "A roof.",
    }),
  ]);

const plan = (history: ReadonlyArray<Message>, window: number) =>
  Summary.plan({ instructions: "", history, window, over: false });

it("counts what a photo takes of the window, and names the ones it leaves out", () => {
  assert.isTrue(Option.isNone(plan(photos(3), 10_000)));

  const [asked] = Option.toArray(plan(photos(5), 10_000));
  const [, user] = asked?.prompt.content ?? [];

  assert.strictEqual(asked?.keptFrom, MessageId.fromUuid(uuid(10)));
  assert.include(JSON.stringify(user?.content), "[Person sent the picture] roof-4.jpg");
  assert.notInclude(JSON.stringify(user?.content), "roof-5.jpg");
});

it("shows as many pages of each scan in a message as leave room for the rest, and every photo", () => {
  const scan = FileContent.cases.Pdf.make({
    pages: 48,
    chars: 0,
    pictures: Array.makeBy(20, (page) => ({ page, width: 1108, height: 1568 })),
    unread: 28,
  });

  const [roof] = [photo(1)];
  const contents = [scan, scan, ...(roof.type === "file" ? [roof.content] : [])];

  assert.strictEqual(ShownFiles.picturesOf([scan], 128_000), 20);
  assert.strictEqual(ShownFiles.picturesOf(contents, 1_000_000), 39);
  assert.strictEqual(ShownFiles.picturesOf(contents, 32_000), 5);
  assert.isBelow(ShownFiles.tokensOf(contents, 32_000), 16_000);
});

it("summarises once a thread holds more photos than one request may carry", () => {
  assert.isTrue(Option.isNone(plan(photos(40), 1_000_000)));
  assert.isTrue(Option.isSome(plan(photos(41), 1_000_000)));
});
