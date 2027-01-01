import { browser } from "$app/env";
import { createSubscriber, MediaQuery } from "svelte/reactivity";

const key = "agent-panel";

/** Whether there is room for the agent beside the thread: Tailwind's `xl`. */
export const hasRoomBeside = new MediaQuery("min-width: 80rem", true);

const afterChange = createSubscriber((update) => {
  addEventListener("storage", update);

  return () => removeEventListener("storage", update);
});

export const agentPanel = {
  /**
   * Whether a thread shows its agent beside it in this browser, where there is room: until you close it. `app.html`
   * hides it before the page shows, as the server can't know.
   */
  get isOpen() {
    if (!browser) {
      return true;
    }

    afterChange();

    return document.documentElement.dataset["agentPanel"] !== "closed";
  },
};

/** Opens or closes it, here and in every other tab. A browser that keeps nothing forgets it with the page. */
export const setAgentPanel = (isOpen: boolean) => {
  const { dataset } = document.documentElement;

  dataset["agentPanel"] = isOpen ? "open" : "closed";

  try {
    localStorage.setItem(key, isOpen ? "open" : "closed");
  } catch {
    // It stays as you set it until the page goes.
  }

  // The browser tells only the other tabs.
  dispatchEvent(new StorageEvent("storage", { key }));
};
