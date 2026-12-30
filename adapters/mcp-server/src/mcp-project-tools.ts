import { Projects } from "@goodbots/core/projects";
import { Origin } from "@goodbots/domain/origin";
import { ProjectId, ProjectNotFound, ProjectStatus } from "@goodbots/domain/project";
import { Text } from "@goodbots/domain/text";
import { Array, DateTime, Effect, Layer, Schema } from "effect";
import { McpServer, Tool, Toolkit } from "effect/ai";
import { McpRequestContext } from "effect/ai/McpSchema";
import { Client } from "./client.ts";

const ProjectView = Schema.Struct({ id: ProjectId, title: Text, status: Text });

const ListProjects = Tool.make("list_projects", {
  description:
    "Lists the user's projects, oldest first: each one's id, title, and the sentence that says where it stands.",
  success: Schema.Struct({ projects: Schema.Array(ProjectView) }),
});

const SetProjectStatus = Tool.make("set_project_status", {
  description:
    "Sets the one sentence that says where a project stands, for the user to read in goodbots. Set it when the project moves forward or gets stuck.",
  parameters: Schema.Struct({
    projectId: ProjectId,
    status: ProjectStatus,
  }),
  success: ProjectView,
  failure: ProjectNotFound,
  failureMode: "return",
  dependencies: [McpRequestContext],
});

const toolkit = Toolkit.make(ListProjects, SetProjectStatus);

const viewOf = ({ id, title, status }: { id: ProjectId; title: string; status: string }) => ({
  id,
  title,
  status,
});

/** Registers the project tools on the MCP server. A status an agent sets is recorded as its activity. */
export const layer = McpServer.toolkit(toolkit).pipe(
  Layer.provide(
    toolkit.toLayer(
      Effect.gen(function* () {
        const projects = yield* Projects.Service;

        return toolkit.of({
          list_projects: () =>
            projects.list.pipe(Effect.map((all) => ({ projects: Array.map(all, viewOf) }))),
          set_project_status: Effect.fn("McpProjectTools.setStatus")(function* ({
            projectId,
            status,
          }) {
            const by = yield* Client.actor;
            const origins = [Origin.cases.Client.make({ client: by.client })] as const;
            const writing = { by, at: yield* DateTime.now };

            return viewOf(yield* projects.setStatus(projectId, status, origins, writing));
          }),
        });
      }),
    ),
  ),
);

export * as McpProjectTools from "./mcp-project-tools.ts";
