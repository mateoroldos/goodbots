<script lang="ts">
  const colours = [
    { name: "Mohawk", hex: "#ff4fa3" },
    { name: "Green bot", hex: "#58c469" },
    { name: "Cap", hex: "#9a2fe0" },
    { name: "Orange bot", hex: "#ff6a13" },
    { name: "Yellow bot", hex: "#ffc928" },
    { name: "Ink", hex: "#090b0c" },
    { name: "Paper", hex: "#f9fbfb" },
  ];

  let copied = $state("");
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy(hex: string) {
    try {
      await navigator.clipboard.writeText(hex);
    } catch {
      return;
    }

    copied = hex;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = ""), 1500);
  }
</script>

<ul class="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-7">
  {#each colours as { name, hex } (hex)}
    <li>
      <button
        type="button"
        onclick={() => copy(hex)}
        aria-label="Copy {name}, {hex}"
        class="w-full cursor-pointer rounded-md text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span class="block h-20 border" style:background={hex}></span>
        <span class="mt-2 block font-medium">{name}</span>
        <span class="block text-muted-foreground">{copied === hex ? "Copied" : hex}</span>
      </button>
    </li>
  {/each}
</ul>
<span role="status" class="sr-only">{copied && `Copied ${copied}`}</span>
