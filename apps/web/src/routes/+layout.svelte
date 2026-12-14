<script lang="ts">
  import "../app.css";
  import { page } from "$app/state";
  import type { LayoutProps } from "./$types";

  let { data, children }: LayoutProps = $props();
</script>

<div class="app">
  <aside class="side">
    <a class="brand" href="/">goodbots</a>

    {#if data.projects.length > 0}
      <h2 class="heading" id="projects">Projects</h2>
      <ul aria-labelledby="projects">
        {#each data.projects as project (project.id)}
          <li class="project"><span class="dot" aria-hidden="true"></span>{project.title}</li>
        {/each}
      </ul>
    {/if}

    <h2 class="heading" id="threads">Threads</h2>
    <nav aria-labelledby="threads">
      <a class="item new" href="/" aria-current={page.url.pathname === "/" ? "page" : undefined}
        >New thread</a
      >
      {#each data.threads as thread (thread.id)}
        <a
          class="item"
          href="/threads/{thread.id}"
          aria-current={page.params.threadId === thread.id ? "page" : undefined}>{thread.title}</a
        >
      {/each}
    </nav>
  </aside>

  <main class="content">
    {@render children()}
  </main>
</div>

<style>
  .app {
    display: grid;
    grid-template-columns: 232px minmax(0, 1fr);
    min-height: 100vh;
  }

  .side {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-3) 12px;
    background: var(--surface);
    border-right: 1px solid var(--line);
  }

  .brand {
    font-family: var(--serif);
    font-size: 19px;
    color: inherit;
    text-decoration: none;
    padding: 0 var(--space-2) var(--space-3);
  }

  .heading {
    margin: 18px var(--space-2) 6px;
    font: 500 12px var(--sans);
    color: var(--muted);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  nav {
    display: grid;
    gap: 2px;
  }

  .project,
  .item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 6px var(--space-2);
    border-radius: var(--radius);
    color: var(--ink);
  }

  .item {
    text-decoration: none;
  }

  .item:hover,
  .item[aria-current="page"] {
    background: var(--hover);
  }

  .new {
    color: var(--muted);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
  }
</style>
