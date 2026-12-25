import http from "node:http";
import { Stream } from "effect";

/**
 * Sends a plain HTTP request to the address it names. Bun's fetch would hand it to the proxy in `HTTP_PROXY`, token and
 * all, and has no way to turn that off for one request. Over HTTPS a proxy only passes on what it can't read.
 */
export const directFetch = (input: string | URL | Request, init: RequestInit = {}) => {
  const { promise, resolve, reject } = Promise.withResolvers<Response>();

  const request = http.request(
    // Effect gives an address, never a request.
    `${input}`,
    {
      method: init.method ?? "GET",
      headers: Object.fromEntries(new Headers(init.headers)),
    },
    (answer) => {
      const headers = new Headers();

      for (let at = 0; at < answer.rawHeaders.length; at += 2) {
        headers.append(answer.rawHeaders[at] ?? "", answer.rawHeaders[at + 1] ?? "");
      }

      const status = answer.statusCode ?? 502;
      const isEmpty = [204, 205, 304].includes(status);

      const body = Stream.toReadableStream(
        Stream.fromAsyncIterable<Uint8Array, unknown>(answer, (error) => error),
      );

      resolve(new Response(isEmpty ? null : body, { status, headers }));
    },
  );

  request.on("error", reject);
  init.signal?.addEventListener("abort", () => {
    // Without a reason of its own: on an answer that has begun, Bun would throw one where nobody can catch it.
    request.destroy();
    reject(init.signal?.reason);
  });

  void new Response(init.body)
    .arrayBuffer()
    .then((body) => request.end(new Uint8Array(body)), reject);

  return promise;
};
