import { Equal } from "effect";
import type { AgentDraft } from "@goodbots/domain/agent";

/** What an agent's form holds. */
interface Written {
  readonly name: string;
  readonly instructions: string;
  readonly face?: AgentDraft["face"] | undefined;
}

/** Whether saving `now` would change what `start` holds, compared as they are saved: without the space around them. */
export const isChanged = (start: Written, now: Written) =>
  now.name.trim() !== start.name.trim() ||
  now.instructions.trim() !== start.instructions.trim() ||
  !Equal.equals(now.face, start.face);
