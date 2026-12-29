/** A file the browser saves and never opens: here, one could hold a page that acts as you. */
export const asDownload = (name: string, bytes: Uint8Array) => {
  // As RFC 5987 writes a name that isn't plain ASCII, whose rules leave `'()*` out.
  const written = encodeURIComponent(name).replaceAll(
    /['()*]/g,
    (sign) => `%${sign.charCodeAt(0).toString(16)}`,
  );

  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${written}`,
    },
  });
};
