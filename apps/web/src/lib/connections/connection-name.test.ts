import { Option } from "effect";
import { expect, it } from "vitest";
import { nameFrom } from "./connection-name.ts";

it.each([
  ["https://mcp.linear.app/mcp", "linear"],
  ["https://notes.example/mcp", "notes"],
  ["https://api.shop.co.uk", "shop"],
  ["https://mail-mcp.example.com/", "example"],
  ["https://gmailmcp.googleapis.com/mcp/v1", "googleapis"],
  ["https://93.184.215.14/mcp", undefined],
  ["https://localhost/mcp", undefined],
  ["https://xn--nxasmq6b.example/mcp", undefined],
  ["not an address", undefined],
])("names what is at %s", (address, name) => {
  expect(Option.getOrUndefined(nameFrom(address))).toBe(name);
});
