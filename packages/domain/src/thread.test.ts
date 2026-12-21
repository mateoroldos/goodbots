import { assert, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Text } from "./text.ts";
import { titleFrom } from "./thread.ts";

it("titles a thread by its first message's first line, cut at a word when it is long", () => {
  assert.deepStrictEqual(
    [
      "Is Sofi booked?",
      "Flights\n\nSofi and Juli fly to Rio in March.",
      // A line ends where any line break is.
      "Hotel\r\nIn Rio\u2028by the beach",
      "Plan the trip to Rio for Sofi and Juli in March, with a stop in Lima",
      // The cut falls at a word's end.
      "Plan the trip to Rio for Sofi and Juli in March and April",
      // The cut falls inside a word, which goes.
      "Plan the trip to Rio for Sofi and Juli in Marchtime, then on to Lima",
      // One long word, as an address is: cut where the title ends.
      `Read https://example.org/${"a".repeat(60)}`,
      // Whole characters, not halves of one.
      "💺".repeat(60),
    ].map(titleFrom),
    [
      "Is Sofi booked?",
      "Flights",
      "Hotel",
      "Plan the trip to Rio for Sofi and Juli in March,…",
      "Plan the trip to Rio for Sofi and Juli in March…",
      "Plan the trip to Rio for Sofi and Juli in…",
      `Read https://example.org/${"a".repeat(23)}…`,
      `${"💺".repeat(48)}…`,
    ],
  );
});

it.effect.prop(
  "gives every message a title: some text with no space around it, of 48 characters and … at most, that starts the message",
  [Text, Text],
  ([first, rest]) =>
    Effect.sync(() => {
      const text = `${first}\n${rest}`;
      const title = titleFrom(text);
      const kept = title.endsWith("…") && !text.startsWith(title) ? title.slice(0, -1) : title;

      assert.isTrue(Schema.is(Text)(title));
      assert.isAtMost(Array.from(new Intl.Segmenter().segment(title)).length, 49);
      assert.isTrue(text.trimStart().startsWith(kept));
    }),
);
