<script lang="ts">
  import { resolve } from "$app/paths";
  import type { Picture } from "#lib/threads/lines.ts";

  interface Props {
    pictures: ReadonlyArray<Picture>;
  }

  let { pictures }: Props = $props();
</script>

<!-- Each is held to 20 or 10 rem high by its width: held by its height, it would take no space until it loads. -->
<ul class="flex flex-wrap justify-end gap-2" aria-label="Pictures you sent">
  {#each pictures as { id, name, width, height } (id)}
    <li class="min-w-0">
      <a
        href={resolve("/files/[fileId]/picture", { fileId: id })}
        target="_blank"
        class="block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        style:max-width="{((pictures.length === 1 ? 20 : 10) * width) / height}rem"
      >
        <img
          src={resolve("/files/[fileId]/picture", { fileId: id })}
          alt={name}
          {width}
          {height}
          class="rounded-xl border"
        />
      </a>
    </li>
  {/each}
</ul>
