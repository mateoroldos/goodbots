/**
 * A model that runs on this machine and never thinks: it speaks OpenAI's chat completions, so goodbots runs whole
 * without a provider. It answers a tool's result with the result's start, a message holding lines such as
 * `call SetProjectStatus {"status":"Booked"}` with those tool calls, and anything else with what you said, a picture as
 * its type: `(image/webp)`. A model named `blind`, such as `openai/blind`, refuses pictures. It writes out any recording as `What recording.ogg says.`
 */
import { Array, Predicate, Schema, String } from "effect";

/** A message's text: providers send it as a string, as parts, or leave it out. */
const Content = Schema.Union([
  Schema.String,
  Schema.Array(
    Schema.Struct({
      text: Schema.optional(Schema.String),
      image_url: Schema.optional(Schema.Struct({ url: Schema.String })),
    }),
  ),
  Schema.Null,
]);

/** A chat completions request, only as far as the stand-in reads it. */
const Asked = Schema.Struct({
  model: Schema.String,
  stream: Schema.optional(Schema.Boolean),
  messages: Schema.Array(Schema.Struct({ role: Schema.String, content: Schema.optional(Content) })),
  tools: Schema.optional(
    Schema.Array(Schema.Struct({ function: Schema.Struct({ name: Schema.String }) })),
  ),
});

const decodeAsked = Schema.decodeUnknownPromise(Asked);

const textOf = (content: typeof Content.Type | undefined) =>
  Predicate.isString(content)
    ? content
    : Array.join(
        Array.map(
          content ?? [],
          ({ text, image_url }) =>
            text ?? `(${image_url?.url.split(";")[0]?.slice("data:".length)})`,
        ),
        "",
      );

const holdsPicture = ({ content }: (typeof Asked.Type)["messages"][number]) =>
  !Predicate.isString(content) &&
  Array.some(content ?? [], ({ image_url }) => image_url !== undefined);

/** One tool call for each `call Name {json}` line of `text`. */
const callsIn = (text: string) =>
  [...text.matchAll(/^call ([\w-]+) (\{.*\})$/gm)].map(([, name, json], index) => ({
    index,
    id: `call_${crypto.randomUUID()}`,
    type: "function",
    function: { name, arguments: json },
  }));

const answerTo = ({ messages, tools }: typeof Asked.Type) => {
  const last = messages.at(-1);
  const text = textOf(last?.content);

  if (last?.role === "tool") {
    return { content: `The tool answered: ${text.slice(0, 200)}`, calls: [] };
  }

  // Asked to name a thread, as `Title.prompt` asks: the message's first words.
  if (text.startsWith("The message:")) {
    const words = text.slice("The message:".length).trim().split(/\s+/).slice(0, 3);

    return { content: `About ${words.join(" ")}`, calls: [] };
  }

  // Only where tools are offered: a summary's prompt quotes your earlier messages, `call` lines included.
  const calls = last?.role === "user" && (tools ?? []).length > 0 ? callsIn(text) : [];

  return { content: calls.length > 0 ? "" : `You said: ${text}`, calls };
};

/** Starts the stand-in on a free port of this machine, and writes one line per request to `log`. */
export const serve = (log: (line: string) => void) =>
  Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (new URL(request.url).pathname.endsWith("/audio/transcriptions")) {
        const file = (await request.formData()).get("file");

        return Response.json({
          text: Predicate.isString(file) || file === null ? "" : `What ${file.name} says.`,
        });
      }

      const asked = await decodeAsked(await request.json());

      if (String.endsWith("/blind")(asked.model) && Array.some(asked.messages, holdsPicture)) {
        return Response.json({ error: { message: "This model takes no images" } }, { status: 400 });
      }

      const { content, calls } = answerTo(asked);
      const finish_reason = calls.length > 0 ? "tool_calls" : "stop";

      const prompt_tokens = Math.ceil(JSON.stringify(asked.messages).length / 4);
      const completion_tokens = Math.ceil(content.length / 4);

      const usage = {
        prompt_tokens,
        completion_tokens,
        total_tokens: prompt_tokens + completion_tokens,
      };

      log(
        JSON.stringify({
          model: asked.model,
          tools: (asked.tools ?? []).map((tool) => tool.function.name),
          last: asked.messages.at(-1)?.role,
          answered: calls.length > 0 ? calls.map((call) => call.function.name) : "text",
        }),
      );

      const message =
        calls.length > 0
          ? { role: "assistant", content, tool_calls: calls }
          : { role: "assistant", content };

      const base = { id: "chatcmpl-stand-in", created: 1, model: asked.model };

      if (asked.stream !== true) {
        return Response.json({
          ...base,
          object: "chat.completion",
          choices: [{ index: 0, message, finish_reason }],
          usage,
        });
      }

      const chunks = [
        { choices: [{ index: 0, delta: message, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason }], usage },
      ];

      return new Response(
        `${chunks
          .map(
            (chunk) =>
              `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", ...chunk })}\n\n`,
          )
          .join("")}data: [DONE]\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      );
    },
  });

export * as StandIn from "./stand-in.ts";
