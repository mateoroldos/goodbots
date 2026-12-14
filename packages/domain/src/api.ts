import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/http-api";
import { Agent, AgentNotFound } from "./agent.ts";
import { Exchange, Message } from "./message.ts";
import { Project, ProjectNotFound } from "./project.ts";
import { Text } from "./text.ts";
import { StartThread, Thread, ThreadId, ThreadNotFound } from "./thread.ts";

const projects = HttpApiGroup.make("projects").add(
  HttpApiEndpoint.get("list", "/projects", { success: Schema.Array(Project) }),
);

const agents = HttpApiGroup.make("agents").add(
  HttpApiEndpoint.get("list", "/agents", { success: Schema.Array(Agent) }),
);

const threads = HttpApiGroup.make("threads").add(
  HttpApiEndpoint.get("list", "/threads", { success: Schema.Array(Thread) }),
  HttpApiEndpoint.post("start", "/threads", {
    payload: StartThread,
    success: Thread,
    error: [AgentNotFound, ProjectNotFound],
  }),
  HttpApiEndpoint.get("history", "/threads/:threadId/messages", {
    params: { threadId: ThreadId },
    success: Schema.Array(Message),
    error: ThreadNotFound,
  }),
  /** Sends your message and answers once the turn ends. 503 means the agent couldn't answer; your message stays. */
  HttpApiEndpoint.post("send", "/threads/:threadId/messages", {
    params: { threadId: ThreadId },
    payload: Schema.Struct({ text: Text }),
    success: Exchange,
    error: [ThreadNotFound, AgentNotFound, HttpApiError.ServiceUnavailable],
  }),
);

const system = HttpApiGroup.make("system").add(HttpApiEndpoint.get("health", "/health"));

/** What `apps/server` serves and `apps/web` calls, under `/api`. */
export class Api extends HttpApi.make("goodbots")
  .add(projects)
  .add(agents)
  .add(threads)
  .add(system)
  .prefix("/api") {}
