import { StandInServer } from "./stand-in.ts";

/**
 * The stand-in server as a program: it reads a message a line, and prints each answer. A note to crash ends it,
 * after one to forget it refuses what comes next, and after one to chat it prints a line that is no message.
 */
const server = StandInServer.serve();

let session = "";

for await (const line of console) {
  if (line.includes("crash")) {
    process.exit(1);
  }

  const response = await fetch(server.url, {
    method: "POST",
    headers: { "mcp-session-id": session },
    body: line,
  });

  const answer = await response.text();

  session = line.includes("forget") ? "" : (response.headers.get("mcp-session-id") ?? session);

  if (answer !== "") {
    process.stdout.write(`${answer}\n`);
  }

  if (line.includes("chat")) {
    process.stdout.write("Hello.\n");
  }
}

server.stop();
