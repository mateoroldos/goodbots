<script lang="ts">
  import { goto, invalidate } from "$app/navigation";
  import { act, explain } from "#lib/api/client.ts";
  import type { StartThread } from "@goodbots/domain/thread";
  import type { AgentId } from "@goodbots/domain/agent";
  import type { ProjectId } from "@goodbots/domain/project";
  import { Exit } from "effect";
  import type { Mutable } from "effect/Types";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  let title = $state("");
  let agentId = $state<AgentId | undefined>(undefined);
  let projectId = $state<ProjectId | "">("");
  let failure = $state("");

  const start = async (event: SubmitEvent) => {
    event.preventDefault();
    failure = "";

    const chosen = agentId ?? data.agents[0]?.id;

    if (chosen === undefined) {
      failure = "There's no agent yet. Add one to the workspace's agents folder.";

      return;
    }

    const payload: Mutable<StartThread> = { agentId: chosen, title: title.trim() };

    if (projectId !== "") {
      payload.projectId = projectId;
    }

    const exit = await act((api) => api.threads.start({ payload }));

    if (Exit.isFailure(exit)) {
      failure = explain(exit.cause, {
        AgentNotFound: "That agent's file is gone from the workspace.",
        ProjectNotFound: "That project no longer exists.",
      });

      return;
    }

    await invalidate("api:threads");
    await goto(`/threads/${exit.value.id}`);
  };
</script>

<div class="page">
  <h1>Start a thread</h1>
  <p class="lead">Talk to an agent about one thing. It keeps the conversation.</p>

  <form onsubmit={start}>
    <label>
      Title
      <input bind:value={title} placeholder="Flights for Sofi" required />
    </label>

    <label>
      Agent
      <select bind:value={agentId}>
        {#each data.agents as agent (agent.id)}
          <option value={agent.id}>{agent.name}</option>
        {/each}
      </select>
    </label>

    <label>
      Project
      <select bind:value={projectId}>
        <option value="">No project</option>
        {#each data.projects as project (project.id)}
          <option value={project.id}>{project.title}</option>
        {/each}
      </select>
    </label>

    <button type="submit">Start thread</button>
    <p class="error" role="alert">{failure}</p>
  </form>
</div>

<style>
  .page {
    max-width: 520px;
    padding: 48px 40px;
  }

  h1 {
    font-size: 30px;
    margin: 0 0 6px;
  }

  .lead {
    margin: 0 0 var(--space-4);
    color: var(--muted);
  }

  form {
    display: grid;
    gap: var(--space-3);
  }

  label {
    display: grid;
    gap: 6px;
    font-size: 13px;
  }

  button {
    justify-self: start;
  }
</style>
