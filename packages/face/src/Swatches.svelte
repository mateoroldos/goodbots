<script lang="ts" generics="Color extends string">
  interface Props {
    /** What it colors: "Skin". */
    title: string;
    colors: ReadonlyArray<Color>;
    /** A color's name as CSS. */
    css: (color: Color) => string;
    value: Color;
    onchoose: (color: Color) => void;
  }

  let { title, colors, css, value, onchoose }: Props = $props();

  const id = $props.id();
</script>

<div
  role="radiogroup"
  aria-labelledby={id}
  class="flex items-center gap-3 text-sm max-sm:grid max-sm:gap-0"
>
  <span {id} class="w-20 shrink-0 text-muted-foreground">{title}</span>
  <div class="flex gap-2 max-sm:-ml-2.5 max-sm:flex-wrap max-sm:gap-0">
    {#each colors as color (color)}
      <label class="grid cursor-pointer place-items-center max-sm:size-11">
        <input
          type="radio"
          name={id}
          value={color}
          checked={color === value}
          aria-label={color}
          class="peer sr-only"
          onchange={() => onchoose(color)}
        />
        <span
          style:background-color={css(color)}
          class="size-6 rounded-full ring-foreground ring-offset-2 ring-offset-popover outline-2 outline-offset-6 outline-transparent peer-checked:ring-2 peer-focus-visible:outline-ring/50 border border-foreground/15"
        ></span>
      </label>
    {/each}
  </div>
</div>
