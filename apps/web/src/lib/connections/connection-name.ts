import { ConnectionId } from "@goodbots/domain/connection";
import { Array, Option, Result, Schema, String } from "effect";

/** Parts of a host that name no service. */
const common = new Set(["www", "mcp", "api", "app", "com", "co", "org", "net", "gov", "ac"]);

/** A connection's name from where it is, `linear` for `https://mcp.linear.app/mcp`, when its host has one. */
export const nameFrom = (address: string) => {
  const { hostname = "" } = URL.parse(address) ?? {};

  // What an address by number ends with is no letter.
  if (!/[a-z]$/.test(hostname)) {
    return Option.none();
  }

  const words = Array.filterMap(Array.dropRight(String.split(hostname, "."), 1), (word) =>
    common.has(word) ? Result.failVoid : Result.succeed(word.replace(/-?mcp-?/, "")),
  );

  return Option.flatMap(Array.last(words), Schema.decodeUnknownOption(ConnectionId));
};
