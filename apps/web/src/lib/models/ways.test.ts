import { expect, it } from "vitest";
import { waysFor } from "#lib/models/ways.ts";

const chatGpt = "a ChatGPT sign-in";
const anthropic = "an Anthropic key";

it.each([
  [
    "ChatGPT first while no one chose",
    "anthropic/x",
    { isOpen: true, isSetUp: false },
    [chatGpt, anthropic],
  ],
  ["the one in use first", "anthropic/x", { isOpen: true, isSetUp: true }, [anthropic, chatGpt]],
  ["only the chosen one", "anthropic/x", { isOpen: false, isSetUp: false }, [anthropic]],
  ["none for an unknown provider", "nowhere/x", { isOpen: false, isSetUp: false }, []],
])("offers %s", (_, model, standing, takes) => {
  expect(waysFor(model, standing).map((way) => way.takes)).toEqual(takes);
});

it("names ChatGPT's model only where the file names none, as a second line wouldn't count", () => {
  const [open] = waysFor("anthropic/x", { isOpen: true, isSetUp: false });
  const [chosen] = waysFor("chatgpt/x", { isOpen: false, isSetUp: false });

  expect(open?.command).toContain("model: chatgpt/");
  expect(chosen?.command).toBe("bun run login:chatgpt");
});
