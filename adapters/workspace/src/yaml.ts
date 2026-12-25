import { Option, Schema } from "effect";
import type { Document, Pair } from "yaml";
import { isNode } from "yaml";

/** A value as YAML gives it, whatever it is. */
const decodeValue = Schema.decodeUnknownSync(Schema.Unknown);

/** What `node` holds, if it can be read: an alias to nothing can't, nor more aliases than a file of settings has. */
export const valueOf = (document: Document.Parsed, node: Pair["value"]) =>
  Option.liftThrowable(() => decodeValue(isNode(node) ? node.toJS(document) : node))();

export * as Yaml from "./yaml.ts";
