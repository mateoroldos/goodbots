<script lang="ts">
  import { nameOf } from "./prompt.ts";
  import { yours } from "./yours.svelte.ts";
</script>

{nameOf(yours.name)}
