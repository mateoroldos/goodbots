import { assert, it } from "@effect/vitest";
import type { Schema } from "effect";
import type { ApprovalWords } from "#lib/approvals/approval-words.ts";
import { callView } from "#lib/tools/call-view.ts";
import { approvalPost } from "./approval-post.ts";

const wordsOf = (name: string, params: Schema.Json, isOutside = false): ApprovalWords => {
  const asked = { call: { name, params }, isOutside };

  return {
    who: isOutside ? "claude-code" : "Nina",
    asked,
    call: callView(asked, { project: undefined, memory: undefined, schedule: undefined }),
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
