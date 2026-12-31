import type { LineChange } from "@goodbots/domain/agent";
import type { Approval, Decision } from "@goodbots/domain/approval";
import type { FileRefused } from "@goodbots/domain/file";
import type { Turn } from "@goodbots/domain/turn";
import type { Effect } from "effect";
import { Context } from "effect";

/** An approval as a chat shows it, in Markdown that says nothing the call only pretends to. */
export interface ApprovalText {
  /** What would happen, in one line. */
  readonly title: string;
  /** All of it: who asks, what leaves goodbots, and why it asks. */
  readonly whole: string;
  readonly approve: string;
  readonly decline: string;
}

/** How a channel says what the web app shows, so both use the same words. */
export interface Interface {
  readonly approval: (approval: Approval) => Effect.Effect<ApprovalText>;
  /** What you decided on an approval, in a word. */
  readonly decision: (decision: Decision) => string;
  /** Why a turn failed, and what you can do. */
  readonly failure: (turn: Turn) => string;
  /** That an agent changed its instructions, what it changed, and where you undo it. */
  readonly instructed: (change: LineChange) => string;
  /** Why the agent doesn't get a file, and what you can do. `lost`: the service didn't hand it over. */
  readonly notAdded: (name: string, why: FileRefused["why"] | "lost") => string;
  /** The web app, by name: a link when it has an address your phone can open. */
  readonly app: string;
}

export class Service extends Context.Service<Service, Interface>()("@goodbots/core/ChannelWords") {}

export * as ChannelWords from "./channel-words.ts";
