import { resolve } from "$app/paths";

/** What tells the project you are looking at: the page's address, and the threads it may be about. */
interface Place {
  readonly params: {
    readonly projectId?: string | undefined;
    /** Where memories belong: a project, or "everywhere". */
    readonly place?: string | undefined;
    readonly threadId?: string | undefined;
  };
  readonly url: { readonly searchParams: Pick<URLSearchParams, "get"> };
}

/** The page that starts a thread, in the project you are looking at: its page, its
 * memories, one of its threads, or a new one. */
export const newThreadHref = (
  { params, url }: Place,
  threads: ReadonlyArray<{ readonly id: string; readonly projectId: string | undefined }>,
) => {
  const projectId =
    params.projectId ??
    (params.place === "everywhere" ? undefined : params.place) ??
    threads.find(({ id }) => id === params.threadId)?.projectId ??
    url.searchParams.get("projectId");

  return projectId === null
    ? resolve("/threads/new")
    : `${resolve("/threads/new")}?projectId=${encodeURIComponent(projectId)}`;
};

/** Where a key is text you type, or picks an option. */
const takesKeys = "input, textarea, select, [contenteditable]";

/** Whether a key press asks for a new thread: C alone, while nothing else is waiting for keys. */
export const isNewThreadKey = (event: KeyboardEvent) => {
  const { key, ctrlKey, metaKey, altKey, shiftKey, repeat, defaultPrevented } = event;

  return (
    key.toLowerCase() === "c" &&
    !(ctrlKey || metaKey || altKey || shiftKey || repeat || defaultPrevented) &&
    document.activeElement?.matches(takesKeys) !== true &&
    // A dialog or a sheet covers the page.
    document.querySelector("[role=dialog], [role=alertdialog]") === null
  );
};
