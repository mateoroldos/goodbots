<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ClassValue, HTMLAttributes } from "svelte/elements";

  interface Props extends HTMLAttributes<HTMLElement> {
    class?: ClassValue;
    children: Snippet;
  }

  let { class: className, children, ...rest }: Props = $props();
</script>

<!-- Stays at the top, and the page fades out under it: no line. `app.html`, or `ProjectTabs` for its own, keeps what has
     the focus from under it. -->
<header
  {...rest}
  class={[
    "sticky top-0 z-20 shrink-0 bg-background after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-7 max-md:after:h-4 after:bg-linear-to-b after:from-background after:to-transparent",
    className,
  ]}
>
  {@render children()}
</header>
