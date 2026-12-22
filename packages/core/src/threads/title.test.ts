import { assert, it } from "@effect/vitest";
import { Effect, Option, Stream } from "effect";
import { Title } from "./title.ts";

it("takes the title out of what a model wrote, and none from an answer", () => {
  assert.deepStrictEqual(
    [
      "Flights to Rio for Sofi",
      '"Flights to Rio for Sofi."\n',
      "<think>The user wants flights.\nLet me name it.</think>\n\nTitle: Flights to Rio for Sofi",
      "**Flights to Rio for Sofi**\n\nI picked this because it names the trip.",
      // An answer, not a name.
      "Sure! Sofi is booked on the 9:40 flight to Rio on March 3, and Juli flies the day after.",
      `Flights ${"x".repeat(60)}`,
      ' "" \n',
      // Thinking that never ends.
      "<think>\nThe user wants flights to Rio",
      "<thinking>Hm.</thinking>\nHere is the title:\n**Title:** Flights to Rio for Sofi",
      "\u202EFlights to Rio\u0007 for Sofi",
      // Long answers are read by their start only: this one ends at once.
      `Flights to Rio for Sofi\n${" ".repeat(200_000)}x${".".repeat(200_000)}`,
    ].map((written) => Option.getOrElse(Title.cleaned(written), () => "none")),
    [
      "Flights to Rio for Sofi",
      "Flights to Rio for Sofi",
      "Flights to Rio for Sofi",
      "Flights to Rio for Sofi",
      "none",
      "none",
      "none",
      "none",
      "Flights to Rio for Sofi",
      "Flights to Rio for Sofi",
      "Flights to Rio for Sofi",
    ],
  );
});

it("cuts the message it sends at a whole character", () => {
  const sent = JSON.stringify(Title.prompt(`${"a".repeat(999)}😀 and more`));

  assert.isFalse(/\\ud83d/i.test(sent));
});

it.effect("stops reading a model's answer once it holds more than a title is read from", () =>
  Effect.gen(function* () {
    // A model that never stops writing.
    const endless = Stream.forever(
      Stream.make({ type: "text-delta" as const, id: "reply", delta: "and then " }),
    );

    const read = yield* Title.written(endless);

    assert.deepStrictEqual([read.length, Title.cleaned(read)], [504, Option.none()]);
  }),
);
