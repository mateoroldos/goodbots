import { expect, it } from "vitest";
import { returnAddress } from "./return-address.ts";

it.each([
  ["http://127.0.0.1:4321/tools", "http://127.0.0.1:4321/connections/callback"],
  ["https://bots.example/tools", "https://bots.example/connections/callback"],
  // Services refuse plain http but to the machine your browser is on.
  ["http://box.lan:4321/tools", "http://127.0.0.1:4321/connections/callback"],
])("sends a browser on %s back to %s", (page, address) => {
  expect(returnAddress(new URL(page))).toBe(address);
});
