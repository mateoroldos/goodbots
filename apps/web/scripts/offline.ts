/**
 * Starts the built goodbots against the stand-in model, in a scratch folder, so nothing reaches a provider and
 * nothing touches `data/`. Set `GOODBOTS_HTTP_PORT` to move it, and `GOODBOTS_OFFLINE_DIR` to keep its folder.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StandInServer } from "@goodbots/mcp-client/stand-in";
import { StandIn } from "@goodbots/models/stand-in";
import { StandInTelegram } from "@goodbots/telegram/stand-in";

const folder =
  process.env["GOODBOTS_OFFLINE_DIR"] || mkdtempSync(join(tmpdir(), "goodbots-offline-"));

const workspace = join(folder, "workspace");
const port = process.env["GOODBOTS_HTTP_PORT"] || "4390";

/** The web app's folder, so the command runs the same from anywhere. */
const app = join(import.meta.dir, "..");

/** What a provider or Telegram would take: the server offline has no use for them. */
const secrets = new Set([
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "TELEGRAM_BOT_TOKEN",
]);

/** The stand-in for a service agents connect to. Its port is the same each time, as the kept settings name it. */
const notes = StandInServer.serve({ port: Number(port) + 1000 });

notes.token = "sk-placeholder-not-a-key";

/** The stand-in for a service you sign in to with your browser. */
const tasks = StandInServer.serve({ port: Number(port) + 2000, signsIn: true });

/** The stand-in for Telegram. */
const telegram = StandInTelegram.serve({
  port: Number(port) + 3000,
  say: (line) => process.stdout.write(`stand-in ${line}\n`),
});

if (!existsSync(workspace)) {
  mkdirSync(workspace, { recursive: true });
  cpSync(join(app, "../../workspace.example/agents"), join(workspace, "agents"), {
    recursive: true,
  });
  // Offline, every model is the stand-in whatever this says; the name is what a thread shows.
  writeFileSync(
    join(workspace, "goodbots.yaml"),
    `version: 1\nmodel: openai/stand-in\nconnections:\n  notes: { url: "${notes.url}", token: NOTES_TOKEN }\n  tasks: ${tasks.url}\n`,
  );
  mkdirSync(join(folder, "secrets"));
  writeFileSync(join(folder, "secrets", "NOTES_TOKEN"), notes.token);
}

const model = StandIn.serve((line) => process.stdout.write(`stand-in ${line}\n`));

const origin = `http://127.0.0.1:${port}`;

// A proxy set around it would carry requests off this machine: the server's to the stand-ins, and this one's to it.
process.env["NO_PROXY"] = process.env["no_proxy"] = "127.0.0.1,localhost";

const database = join(folder, "goodbots.sqlite");

const server = Bun.spawn(["bun", "./build"], {
  cwd: app,
  stdio: ["inherit", "inherit", "inherit"],
  env: {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !secrets.has(name))),
    GOODBOTS_OFFLINE: `http://127.0.0.1:${model.port}/v1`,
    GOODBOTS_DATABASE: database,
    GOODBOTS_WORKSPACE: workspace,
    GOODBOTS_CHATGPT_AUTH: join(folder, "chatgpt.json"),
    GOODBOTS_SECRETS: join(folder, "secrets"),
    GOODBOTS_TELEGRAM_URL: telegram.url,
    GOODBOTS_API_TOKEN: "local-test-token",
    GOODBOTS_HTTP_HOST: "127.0.0.1",
    GOODBOTS_HTTP_PORT: port,
    GOODBOTS_HTTP_ORIGIN: origin,
    GOODBOTS_HTTP_SHUTDOWN_TIMEOUT: "3",
    GOODBOTS_HTTP_CONNECTION_IDLE_TIMEOUT: "255",
  },
});

process.stdout.write(
  `offline: goodbots on ${origin}, its files in ${folder}; stop it with kill ${process.pid}\nTo try a tool there: GOODBOTS_WORKSPACE=${workspace} GOODBOTS_SECRETS=${join(folder, "secrets")} bun run tool\nTo try a channel there, connect the bot ${telegram.token} on /channels, link it with curl -d '/start <what follows start= in the page's link>' ${telegram.url}/chat, then write to it: curl -d Hello ${telegram.url}/chat, or send it a file: curl --data-binary @photo.jpg '${telegram.url}/send/photo.jpg?caption=Look'\n`,
);

process.on("SIGINT", () => server.kill("SIGINT"));

process.on("SIGTERM", () => server.kill("SIGTERM"));

/** Whether goodbots answers yet. */
const answers = () =>
  fetch(`${origin}/api/health`).then(
    ({ ok }) => ok,
    () => false,
  );

/** Whether the server runs. One that a signal ended has no exit code. */
const isRunning = () => server.exitCode === null && server.signalCode === null;

while (isRunning() && !(await answers())) {
  await Bun.sleep(100);
}

if (isRunning()) {
  // Its output is read, not a terminal's, so it opens no browser: this one is often for a coding agent's.
  const open = Bun.spawn(["bun", "scripts/open.ts"], {
    cwd: app,
    env: { ...process.env, GOODBOTS_DATABASE: database },
    stdout: "pipe",
  });

  process.stdout.write(
    `${await new Response(open.stdout).text()}For another link: GOODBOTS_DATABASE=${database} bun run open\n`,
  );
}

await server.exited;

notes.stop();

tasks.stop();

await telegram.stop();

await model.stop(true);

process.exit(server.exitCode ?? 0);
