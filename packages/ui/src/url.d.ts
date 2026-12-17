// Vite turns a `?url` import into the file's served address.
declare module "*?url" {
  const url: string;
  export default url;
}
