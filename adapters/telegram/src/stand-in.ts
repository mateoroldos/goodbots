import { Option, Schema } from "effect";

const you = 7;

const Button = Schema.Struct({ text: Schema.String, callback_data: Schema.String });

/** What goodbots sends, as far as the stand-in reads it. */
const Sent = Schema.Struct({
  file_id: Schema.optionalKey(Schema.String),
  offset: Schema.optionalKey(Schema.Int),
  timeout: Schema.optionalKey(Schema.Finite),
  message_id: Schema.optionalKey(Schema.Int),
  rich_message: Schema.optionalKey(Schema.Struct({ markdown: Schema.String })),
  reply_parameters: Schema.optionalKey(Schema.Struct({ message_id: Schema.Int })),
  reply_markup: Schema.optionalKey(
    Schema.Struct({ inline_keyboard: Schema.Array(Schema.Array(Button)) }),
  ),
});

type Sent = typeof Sent.Type;

const decodeSent = Schema.decodeUnknownPromise(Sent);

/** A message the bot wrote, as the chat shows it. */
export interface Written {
  readonly id: number;
  readonly markdown: string;
  readonly buttons: ReadonlyArray<typeof Button.Type>;
  /** The message of yours it quotes. */
  readonly quotes?: number;
}

/** What Telegram does wrong. */
type Fault =
  /** Another program reads the bot's messages. */
  | "shared"
  /** You stopped the bot in Telegram. */
  | "blocked"
  | "down";

interface State {
  /** The bot's token. It refuses any other. */
  token: string;
  fault: Fault | undefined;
  /** What the bot wrote, by message. */
  readonly written: Map<number, Written>;
  /** The methods it was asked for, but for the reading of messages. */
  readonly asked: Array<string>;
}

const bot = { id: 1, is_bot: true, first_name: "Stand-in", username: "stand_in_bot" };

const person = (id: number) => ({ id, is_bot: false, first_name: id === you ? "You" : "Stranger" });

const chat = (id: number) => ({ id, type: "private", first_name: "You" });

const ok = (result: Schema.Json) => Response.json({ ok: true, result });

const refused = (status: number, description: string) =>
  Response.json({ ok: false, error_code: status, description }, { status });

const faults: Record<Fault, () => Response> = {
  shared: () => refused(409, "Conflict: terminated by other getUpdates request"),
  blocked: () => refused(403, "Forbidden: bot was blocked by the user"),
  down: () => refused(502, "Bad Gateway"),
};

const asFault = Schema.decodeUnknownOption(Schema.Literals(["shared", "blocked", "down"]));

/** Which methods a fault hits. */
const isHit = (fault: Fault, method: string) =>
  fault === "down" ||
  (fault === "shared" && method === "getUpdates") ||
  (fault === "blocked" && method !== "getUpdates" && method !== "getMe");

/**
 * Telegram on this machine, with one bot and your chat with it, for tests and `dev:offline`. Write and press there
 * with what it returns, or from a terminal: `curl -d "Hello" <url>/chat`, `curl -X POST <url>/chat/101/Run` with
 * the button's own words, `curl --data-binary @photo.jpg <url>/send/photo.jpg?caption=Look` to send a file, with
 * `&album=1` on each file of an album,
 * and `curl <url>/fault/shared` to have it go wrong, up to `curl <url>/fault/none`.
 */
export const serve = (
  options: { readonly port?: number; readonly say?: (line: string) => void } = {},
) => {
  const state: State = {
    token: "123456:stand-in-token-stand-in-token-00",
    fault: undefined,
    written: new Map(),
    asked: [],
  };

  let updates: ReadonlyArray<{
    readonly update_id: number;
    readonly [field: string]: Schema.Json;
  }> = [];

  let lastId = 100;
  let wake = Promise.withResolvers<void>();

  const nextId = () => {
    lastId += 1;

    return lastId;
  };

  const arrive = (update: { readonly [field: string]: Schema.Json }) => {
    updates = [...updates, { update_id: nextId(), ...update }];
    wake.resolve();
    wake = Promise.withResolvers();
  };

  /** What you sent, by the id its message gives it. */
  const files = new Map<string, Uint8Array>();

  /** Sends a file to the bot, a JPEG as a photo and an OGG as a voice note. One of an album has its name. Gives the message's id. */
  const send = (
    name: string,
    bytes: Uint8Array,
    {
      caption,
      album,
    }: { readonly caption?: string | undefined; readonly album?: string | undefined } = {},
  ) => {
    const id = nextId();
    const file = { file_id: `file-${id}`, file_unique_id: `file-${id}`, file_size: bytes.length };

    files.set(file.file_id, bytes);

    arrive({
      message: {
        message_id: id,
        date: Math.floor(Date.now() / 1000),
        chat: chat(you),
        from: person(you),
        ...(caption !== undefined && { caption }),
        ...(album !== undefined && { media_group_id: album }),
        ...(name.endsWith(".jpg")
          ? {
              photo: [
                { ...file, file_id: "thumbnail" },
                { ...file, width: 1, height: 1 },
              ],
            }
          : name.endsWith(".ogg")
            ? { voice: { ...file, duration: 3 } }
            : { document: { ...file, file_name: name } }),
      },
    });

    return id;
  };

  /** Writes to the bot, as you or as `from`. Gives the message's id. */
  const write = (text: string, { from = you }: { readonly from?: number } = {}) => {
    const id = nextId();

    arrive({
      message: {
        message_id: id,
        date: Math.floor(Date.now() / 1000),
        chat: chat(from),
        from: person(from),
        text,
      },
    });

    return id;
  };

  /** Presses the button `label` under the message `id`, as you or as `from`. */
  const press = (id: number, label: string, from = you) => {
    const button = state.written.get(id)?.buttons.find(({ text }) => text === label);

    if (button === undefined) {
      return false;
    }

    arrive({
      callback_query: {
        id: `press-${nextId()}`,
        from: person(from),
        chat_instance: "1",
        data: button.callback_data,
        message: {
          message_id: id,
          date: 1,
          chat: chat(you),
          from: bot,
          text: "asked",
          // What was pressed must be in Telegram's own copy of the message.
          reply_markup: { inline_keyboard: [state.written.get(id)?.buttons ?? []] },
        },
      },
    });

    return true;
  };

  const keep = (id: number, sent: Sent) => {
    const written: Written = {
      id,
      markdown: sent.rich_message?.markdown ?? "",
      buttons: sent.reply_markup?.inline_keyboard.flat() ?? [],
      ...(sent.reply_parameters && { quotes: sent.reply_parameters.message_id }),
    };

    state.written.set(id, written);
    options.say?.(
      [
        `telegram ${id}: ${written.markdown}`,
        ...written.buttons.map(({ text }) => `[${text}]`),
      ].join(" "),
    );

    return ok({ message_id: id, date: 1, chat: chat(you), from: bot, text: written.markdown });
  };

  const read = async ({ offset = 0, timeout = 0 }: Sent, signal: AbortSignal) => {
    updates = updates.filter(({ update_id }) => update_id >= offset);

    if (updates.length === 0) {
      await Promise.race([
        wake.promise,
        Bun.sleep(timeout * 1000),
        new Promise((resolve) => {
          signal.addEventListener("abort", resolve);
        }),
      ]);
    }

    return ok(updates);
  };

  /** What you do in the chat, from a terminal. */
  const fromTerminal = async (request: Request, [id, label]: ReadonlyArray<string>) => {
    if (id === undefined) {
      return new Response(`${write(await request.text())}\n`);
    }

    return press(Number(id), decodeURIComponent(label ?? ""))
      ? new Response("Pressed\n")
      : new Response("No such button\n", { status: 404 });
  };

  const server = Bun.serve({
    port: options.port ?? 0,
    hostname: "127.0.0.1",
    // A read waits longer for a message than a server lets a connection idle.
    idleTimeout: 0,
    fetch: async (request) => {
      const [, first = "", ...rest] = new URL(request.url).pathname.split("/");

      if (first === "fault") {
        state.fault = Option.getOrUndefined(asFault(rest[0]));

        return new Response(`${state.fault ?? "none"}\n`);
      }

      if (first === "chat") {
        return fromTerminal(request, rest);
      }

      if (first === "send") {
        const { searchParams } = new URL(request.url);

        const id = send(decodeURIComponent(rest[0] ?? ""), await request.bytes(), {
          caption: searchParams.get("caption") ?? undefined,
          album: searchParams.get("album") ?? undefined,
        });

        return new Response(`${id}\n`);
      }

      if (first === "file" && rest[0] === `bot${state.token}`) {
        const bytes = files.get(rest[1] ?? "");

        return bytes === undefined
          ? refused(404, "Not Found")
          : new Response(new Uint8Array(bytes));
      }

      const [method = ""] = rest;

      if (first !== `bot${state.token}`) {
        return refused(401, "Unauthorized");
      }

      if (method !== "getUpdates") {
        state.asked.push(method);
      }

      if (state.fault !== undefined && isHit(state.fault, method)) {
        return faults[state.fault]();
      }

      const sent = await decodeSent(await request.json().catch(() => ({})));

      switch (method) {
        case "getMe":
          return ok(bot);
        case "getUpdates":
          return read(sent, request.signal);
        case "sendRichMessage":
          return keep(nextId(), sent);
        case "editMessageText":
          return keep(sent.message_id ?? 0, sent);
        case "getFile":
          return files.has(sent.file_id ?? "")
            ? ok({ file_id: sent.file_id ?? "", file_path: sent.file_id ?? "" })
            : refused(400, "Bad Request: invalid file_id");
        default:
          return ok(true);
      }
    },
  });

  return Object.assign(state, {
    url: `http://127.0.0.1:${server.port}`,
    arrive,
    write,
    send,
    press,
    stop: () => server.stop(true),
  });
};

export * as StandInTelegram from "./stand-in.ts";
