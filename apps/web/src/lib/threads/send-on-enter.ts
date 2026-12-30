/** Whether you write on a touch keyboard. It covers half the screen, and has no Shift and Enter to break a line with. */
export const isTouch = () => matchMedia("(pointer: coarse)").matches;

/**
 * Enter in a writing box submits its `form`, when it `canSend`. A held key does nothing, as it can come from the page
 * before. With another key held, or while an input method composes a word, Enter keeps its own meaning. On a touch keyboard, it breaks the line.
 */
export const sendOnEnter = (
  event: KeyboardEvent,
  { form, canSend }: { readonly form: HTMLFormElement | null; readonly canSend: boolean },
) => {
  const isPlain = !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;

  // Safari ends the composition before the Enter that did it, and marks that key 229.
  const isComposing = event.isComposing || event.keyCode === 229;

  if (event.key !== "Enter" || !isPlain || isComposing || isTouch()) {
    return;
  }

  event.preventDefault();

  if (canSend && !event.repeat) {
    form?.requestSubmit();
  }
};
