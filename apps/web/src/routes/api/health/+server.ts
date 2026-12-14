import type { RequestHandler } from "./$types";

/** For uptime checks: answers 204 while the server runs. */
export const GET: RequestHandler = () => new Response(null, { status: 204 });
