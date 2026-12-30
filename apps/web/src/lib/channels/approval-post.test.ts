import { assert, it } from "@effect/vitest";
import { TaskId } from "@goodbots/domain/task";
import type { Schema } from "effect";
import type { ApprovalWords } from "#lib/approvals/approval-words.ts";
import type { Around } from "#lib/tools/call-view.ts";
import { callView } from "#lib/tools/call-view.ts";
import { approvalPost } from "./approval-post.ts";

const wordsOf = (
  name: string,
  params: Schema.Json,
  isOutside = false,
  around: Partial<Around> = {},
): ApprovalWords => {
  const asked = { call: { name, params }, isOutside };

  return {
    who: isOutside ? "claude-code" : "Nina",
    asked,
    call: callView(asked, {
      project: undefined,
      memory: undefined,
      schedule: undefined,
      ...around,
    }),
    project: undefined,
    reason: undefined,
    why: isOutside ? undefined : "Asks by default.",
    memories: undefined,
  };
};

it("a tool goodbots knows is said in its words, with its own buttons", () => {
  const { title, whole, approve, decline } = approvalPost(
    wordsOf("WebFetch", { url: "https://a.example/b_c" }),
  );

  assert.strictEqual(title, "**Read a page on a\\.example**\n\nNina");

  assert.strictEqual(whole, `${title}\n\n\`https://a.example/b_c\`\n\nAsks by default\\.`);
  assert.deepStrictEqual([approve, decline], ["Read page", "Don't read"]);
});

it("a new status never says what it replaces, which can change while the post stays", () => {
  const { whole } = approvalPost(
    wordsOf("SetProjectStatus", { status: "Booked" }, false, {
      project: { title: "Trip to Rio", status: "Looking" },
      isWaiting: true,
    }),
  );

  assert.include(whole, "Nina\n\n> Booked");
  assert.notInclude(whole, "Looking");
});

it("a new title for a task says which task it is for", () => {
  const { whole } = approvalPost(
    wordsOf(
      "ChangeTask",
      { id: TaskId.fromUuid("019b0000-0000-7000-8000-000000000000"), title: "Book both" },
      false,
      { task: { title: "Book the flights" }, isWaiting: true },
    ),
  );

  assert.include(whole, "Nina\n\n**Task:** `Book the flights`\n\n> Book both");
});

it("a schedule's title stands under its own label, apart from when it runs", () => {
  const { whole } = approvalPost(
    wordsOf("AddSchedule", {
      title: `Trip.\nBecomes: Every hour${" and on".repeat(10)}`,
      ask: "Check it.",
      when: { days: ["monday"], times: ["07:00"] },
    }),
  );

  assert.include(
    whole,
    `Every Monday at 07\\:00\\, in your time zone\n\n**Schedule:** \`Trip.\\nBecomes: Every hour${" and on".repeat(10)}\`\n\n> Check it\\.`,
  );
});

it("another's tool shows its exact name and every param, however deep", () => {
  const { whole } = approvalPost(
    wordsOf(
      "send",
      { to: ["a@b.example", "c"], body: "Hi\n\nBye", options: { urgent: true, tag: null } },
      true,
    ),
  );

  assert.strictEqual(
    whole,
    `**Run** \`send\`

claude\\-code, outside goodbots

**To:**

- \`a@b.example\`
- \`c\`

**Body:**

> Hi
>
> Bye

**Options:**

- **Urgent:** \`true\`
- **Tag:** _null_

claude\\-code didn't say why.`,
  );
});
