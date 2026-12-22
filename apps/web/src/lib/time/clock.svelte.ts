/** The time, kept to the minute while the component that asks for it is on the page. */
export const clock = () => {
  let now = $state(Date.now());

  $effect(() => {
    const everyMinute = setInterval(() => (now = Date.now()), 60_000);

    return () => clearInterval(everyMinute);
  });

  return {
    get now() {
      return now;
    },
  };
};
