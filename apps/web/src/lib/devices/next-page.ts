/** The page of goodbots that `asked` names, in an address anyone could have written; Home for any other. */
export const nextPage = (asked: string, origin = location.origin) => {
  const url = URL.parse(asked, origin);

  return url?.origin === origin ? url.pathname : "/";
};
