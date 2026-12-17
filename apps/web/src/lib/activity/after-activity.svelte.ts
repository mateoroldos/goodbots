/**
 * Runs `refresh` each time `followed` shows a change with activity after the first value the page saw: a change made
 * anywhere, by you in another tab, by an agent, or over MCP. After a restart the count starts over in a new run, so a
 * different run counts as a change too.
 */
export const afterActivity = (
  followed: () => { readonly run: string; readonly activity: number },
  refresh: () => void,
) => {
  let seen: string | undefined;

  $effect(() => {
    const { run, activity } = followed();
    const now = `${run}/${activity}`;

    if (seen !== undefined && now !== seen) {
      refresh();
    }

    seen = now;
  });
};
