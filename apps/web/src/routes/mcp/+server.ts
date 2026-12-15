import { CoreRuntime } from "#lib/server/runtime.ts";
import type { RequestHandler } from "./$types";

/** MCP's Streamable HTTP: requests on POST, a session's stream on GET, its end on DELETE. */
const serve: RequestHandler = ({ request }) => CoreRuntime.mcp(request);

export const GET = serve;
export const POST = serve;
export const DELETE = serve;
