import { browser } from "$app/env";
import { Schema } from "effect";
import { createSubscriber } from "svelte/reactivity";

/** How goodbots looks in this browser. `system`: as the device it is on. */
export const Theme = Schema.Literals(["system", "light", "dark"]);

export type Theme = typeof Theme.Type;

const key = "theme";

const isTheme = Schema.is(Theme);

const afterChange = createSubscriber((update) => {
  addEventListener("storage", update);

  return () => removeEventListener("storage", update);
});

/** What a browser that refuses to keep anything shows until the page goes. */
let unkept: Theme | undefined;

const kept = () => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const theme = {
  /** The one you chose in this browser, also from another tab. The server can't know it. */
  get current(): Theme | undefined {
    if (!browser) {
      return undefined;
    }

    afterChange();

    const chosen = unkept ?? kept();

    return isTheme(chosen) ? chosen : "system";
  },
};

/** Keeps your choice in this browser. The script in `app.html` puts it on, here and in every other tab. */
export const chooseTheme = (chosen: Theme) => {
  try {
    localStorage.setItem(key, chosen);
    unkept = undefined;
  } catch {
    unkept = chosen;
  }

  // The browser tells only the other tabs.
  dispatchEvent(new StorageEvent("storage", { key, newValue: chosen }));
};
