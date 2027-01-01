<script lang="ts">
  import { resolve } from "$app/paths";
  import NewAgentForm from "#lib/agents/NewAgentForm.svelte";
  import Headline from "#lib/page/Headline.svelte";
  import PageBar from "#lib/page/PageBar.svelte";
  import PageColumn from "#lib/page/PageColumn.svelte";
  import PageTitle from "#lib/page/PageTitle.svelte";
</script>

<!-- Not under `/agents/`, where it would hide the page of an agent called New. -->
<PageTitle title="New agent" />
<PageBar title="New agent" parents={[{ title: "Agents", href: resolve("/agents") }]} />

<PageColumn>
  <Headline>New agent</Headline>
  <NewAgentForm />
</PageColumn>
