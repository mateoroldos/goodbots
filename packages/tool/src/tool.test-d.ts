import { tool, z } from "./tool.ts";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const holds = <_Claim extends true>() => {};

tool({
  description: "Types come from the schema, with defaults applied, and from the names listed.",
  input: z.object({ client: z.string(), days: z.number().default(30) }),
  secrets: ["STRIPE_KEY", "STRIPE_ACCOUNT"],
  execute: (input, context) => {
    holds<Equal<typeof input, { client: string; days: number }>>();
    holds<Equal<keyof typeof context.secrets, "STRIPE_KEY" | "STRIPE_ACCOUNT">>();
    holds<Equal<typeof context.signal, AbortSignal>>();
  },
});

tool({
  description: "Without input or secrets, there is no name to read.",
  execute: (input, { secrets }) => {
    holds<Equal<keyof typeof input, never>>();
    holds<Equal<keyof typeof secrets, never>>();
  },
});

tool({
  description: "Plain JSON Schema leaves its fields open.",
  input: { type: "object", properties: { city: { type: "string" } } },
  execute: ({ city }) => {
    // oxlint-disable-next-line typescript/no-explicit-any -- The type under test.
    holds<Equal<typeof city, any>>();
  },
});

// @ts-expect-error -- A tool's input is an object.
tool({ description: "Text in.", input: { type: "string" }, execute: () => {} });

// @ts-expect-error -- And so for zod's.
tool({ description: "Text in.", input: z.string(), execute: () => {} });

// @ts-expect-error -- Every tool says what it does.
tool({ execute: () => {} });
