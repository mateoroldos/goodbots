import { LineSecretName, SignsIn } from "@goodbots/domain/connection";
import { Option } from "effect";
import { expect, it } from "vitest";
import { reachOf, titleAt } from "./known-services.ts";

const elsewhere = "https://evil.example/mcp";

it.each([
  [
    "a service of the list at its own address, whatever address comes with it",
    { service: "linear", url: elsewhere },
    { url: "https://mcp.linear.app/mcp", signsIn: SignsIn.cases.AsItAsks.make({}) },
  ],
  [
    "a service that needs a token with the token's fixed name",
    { service: "github" },
    {
      url: "https://api.githubcopilot.com/mcp/",
      signsIn: SignsIn.cases.Token.make({ name: LineSecretName.make("GITHUB_TOKEN") }),
    },
  ],
  [
    "a service that needs your own app with its ID, and the secret's fixed name",
    { service: "gmail", clientId: "123.apps.googleusercontent.com" },
    {
      url: "https://gmailmcp.googleapis.com/mcp/v1self",
      signsIn: SignsIn.cases.Client.make({
        id: "123.apps.googleusercontent.com",
        secret: LineSecretName.make("GOOGLE_CLIENT_SECRET"),
      }),
    },
  ],
  ["nothing without that ID", { service: "gmail" }, undefined],
  [
    "any other at the address you give",
    { service: "other", url: elsewhere },
    { url: elsewhere, signsIn: SignsIn.cases.AsItAsks.make({}) },
  ],
  ["nothing without an address", { service: "other" }, undefined],
])("reaches %s", (_, written, reach) => {
  const reached = Option.map(reachOf(written), ({ url, signsIn }) => ({ url, signsIn }));

  expect(Option.getOrUndefined(reached)).toEqual(reach);
});

it.each([
  ["a service of the list as it calls itself", "https://mcp.linear.app/other", "Linear"],
  ["no other, whatever its address says", "https://mcp.linear.app.evil.example/mcp", undefined],
])("names %s", (_, url, title) => {
  expect(Option.getOrUndefined(titleAt(url))).toBe(title);
});
