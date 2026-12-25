# Your tools

Each `.ts` file directly in this folder is a tool that goodbots' agents can call from their next turn. There is nothing to install, build or restart.

```ts
import { tool, z } from "goodbots/tool";

export default tool({
  description: "Creates an invoice for a client and gives its number.",
  input: z.object({ client: z.string(), amount: z.number().positive() }),
  secrets: ["INVOICES_KEY"],
  execute: async ({ client, amount }, { secrets, signal }) => {
    const response = await fetch("https://invoices.example/api", {
      method: "POST",
      headers: { authorization: `Bearer ${secrets.INVOICES_KEY}` },
      body: JSON.stringify({ client, amount }),
      signal,
    });

    if (!response.ok) throw new Error(`The invoice wasn't created: ${await response.text()}`);

    return await response.json();
  },
});
```

## Rules

- **Name:** the file's: lowercase letters, digits and `-`, up to 64. One tool a file, as its default export.
- **Not tools:** folders, `*.test.ts` and `*.d.ts`. Put what tools share in `lib/`.
- **`description`:** what it does and when to use it. An agent chooses the tool by it.
- **`input`:** a `z.object`, of zod 4, checked before `execute` runs; a field it doesn't have is refused. `.describe()` a field whose name doesn't say it all. Leave `input` out for a tool that takes nothing.
- **Dates:** text, as `z.iso.date()` or `z.iso.datetime()`. `z.date()` can't be told to an agent.
- **Answer:** return text, or what JSON holds. An agent reads at most 1,000,000 characters; return what it needs. A `Response`, a file or a stream isn't an answer: return its text.
- **Failure:** throw. The agent reads the message, so say what to do about it.
- **`readOnly: true`:** only for a tool that changes nothing anywhere.
- **Work goes in `execute`:** the rest of the file runs each time goodbots reads it, without secrets.
- **Limits:** two minutes a call. `signal` aborts when the call is stopped: pass it to `fetch`.
- **Secrets:** name them in `secrets` and take their values from `execute`'s second argument. They aren't in `process.env`. Save a value in goodbots' environment or as a file in `data/secrets/`: `bun run tool` gives the command for one that is missing. Never write one in this folder: versions keep it for good.
- **Paths:** a tool runs in this folder, so `lib/count.py` is the one here.
- **State:** each call is a new process. Keep what must last in a file outside this folder: one written here makes goodbots read every tool again, and is saved in a version.
- **Imports from outside this folder:** goodbots doesn't notice when they change.

## Packages

Run `bun add <package>` here, and `bun add -d @types/<package>` for one that brings no types. `Bun` itself works with no install; for its types, run `bun add -d @types/bun` and add `"types": ["bun"]` to the `compilerOptions` in `tsconfig.json`.

## Check it, then try it

Here, before you say it is done, check the types:

```sh
bunx -p typescript tsc --noEmit
```

In the goodbots repository, as an agent would call it:

```sh
bun run tool                                              # your tools, and what is wrong with them
bun run tool create-invoice                               # the input it takes
bun run tool create-invoice '{"client":"Tomi","amount":100}'
```

## A script in another language

Give it its input as text to read, never in a shell's command line or as an argument, which has a limit. Add Bun's types first, as above.

`count-words.ts`:

```ts
import { tool, z } from "goodbots/tool";

export default tool({
  description: "Counts the words of a text.",
  input: z.object({ text: z.string() }),
  readOnly: true,
  execute: async (input) => {
    const script = Bun.spawn(["python3", "lib/count.py"], {
      stdin: new Blob([JSON.stringify(input)]),
      stderr: "pipe",
    });

    const [answer, problem] = await Promise.all([
      new Response(script.stdout).text(),
      new Response(script.stderr).text(),
    ]);

    if ((await script.exited) !== 0) throw new Error(problem);

    return answer;
  },
});
```

`lib/count.py`:

```python
import json
import sys

text = json.load(sys.stdin)["text"]

print(len(text.split()))
```

The script sees `PATH`, `HOME`, `LANG`, `TZ` and `TMPDIR`. Give it a secret through `env: { ...process.env, KEY: secrets.KEY }`.
