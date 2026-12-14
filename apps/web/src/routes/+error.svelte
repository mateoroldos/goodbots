<script lang="ts">
  import { page } from "$app/state";
</script>

<div class="p-8">
  <h1 class="max-w-md text-2xl font-semibold tracking-tight">{page.error?.message}</h1>
</div>
