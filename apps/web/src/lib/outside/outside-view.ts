import type { AllGiven } from "@goodbots/domain/given";
import { Given } from "@goodbots/domain/given";
import { Origin } from "@goodbots/domain/origin";
import type { Origins } from "@goodbots/domain/origin";
import { Array } from "effect";
import { quotedName, readable } from "#lib/text/agent-text.ts";
import { toolWords } from "#lib/tools/tool-words.ts";

/** What the amber badge says of a text from outside goodbots: where it came from, and what that means for you. */
export interface OutsideView {
  readonly label: string;
  readonly why: string;
}

/** What a tool that reaches outside gave, by the tool's name. */
const toolOrigin = (name: string) => {
  if (name === "WebSearch") {
    return { label: "Web search", from: "a web search" };
  }

  // A page that was read is named by its address.
  if (name === "WebFetch") {
    return { label: "Page that didn’t load", from: "a page that didn’t load" };
  }

  if (name === "ListSchedules") {
    return { label: "Schedules", from: "its schedules" };
  }

  if (name === "ReadBoard") {
    return { label: "The Board", from: "its project’s Board" };
  }

  const said = toolWords(name);
  const label = said?.of ?? said?.words ?? readable(name);

  return {
    label,
    from: said !== undefined && said.of === undefined ? `your tool ${label}` : label,
  };
};

/** An origin on a badge, and in a sentence after "text from". */
const wordsOf = Origin.match({
  Page: ({ url }) => {
    const { host } = new URL(url);

    return { label: host, from: host };
  },
  Tool: ({ name }) => toolOrigin(name),
  File: ({ name }) => ({ label: readable(name), from: `the file ${readable(quotedName(name))}` }),
  Client: ({ client }) => ({ label: "Outside goodbots", from: readable(quotedName(client)) }),
});

const listed = new Intl.ListFormat("en-GB");

/** The first of `names`, and how many more there are. */
const inShort = (names: ReadonlyArray<string>, most: number) => {
  const all = Array.dedupe(names);
  const rest = all.length - most;

  const said = rest > 0 ? [...all.slice(0, most), `${rest} more`] : all;

  return listed.format(said);
};

const labelOf = (origins: Origins) =>
  inShort(
    Array.map(origins, (origin) => wordsOf(origin).label),
    1,
  );

const fromOf = (origins: Origins) =>
  inShort(
    Array.map(origins, (origin) => wordsOf(origin).from),
    2,
  );

/** Where text came from. Who read it may have read it in a memory, so no sentence says that they read the page itself. */
const textFrom = (origins: Origins) => `text from ${fromOf(origins)}`;

/** Only agents goodbots doesn't run are behind it. */
const isFromClients = (origins: Origins) => Array.every(origins, Origin.guards.Client);

const ifCorrect = "If it’s true, press “It’s correct” and new threads won’t ask you because of it.";

/** For a memory `who` saved. */
export const memoryOutside = (who: string, origins: Origins): OutsideView => ({
  label: `Remembered after reading ${fromOf(origins)}`,
  why: `${who} saved this after reading ${textFrom(origins)}. ${ifCorrect}`,
});

/** For a project's status. */
export const statusOutside = (origins: Origins): OutsideView => ({
  label: labelOf(origins),
  // An agent that read an outside agent's status may have set it since, so it doesn't say who set it.
  why: `${
    isFromClients(origins)
      ? `This may come from ${fromOf(origins)}, outside goodbots.`
      : `An agent set this after reading ${textFrom(origins)}.`
  } ${ifCorrect}`,
});

/** For what an agent put on a project's Board. */
export const boardOutside = (origins: Origins): OutsideView => ({
  label: labelOf(origins),
  why: `An agent wrote this after reading ${textFrom(origins)}. Check it before you rely on it.`,
});

/** For what a schedule asks, which `who` wrote. */
export const scheduleOutside = (who: string, origins: Origins): OutsideView => ({
  label: labelOf(origins),
  why: `${who} wrote this after reading ${textFrom(origins)}. Tools you set to “ask after outside text” ask you in each of its runs.`,
});

/** What a thread was given that has outside text behind it, a phrase for each kind. */
const givenWords = (given: AllGiven) => {
  const memories = given.flatMap((one) => (Given.guards.Memory(one) ? [one] : []));
  const saved = memories.flatMap(({ origins }) => origins);
  const statuses = given.flatMap((one) => (Given.guards.Status(one) ? [one.origins] : []));

  const [fromClients, fromAgents] = [
    statuses.filter(isFromClients).flat(),
    statuses.filter((origins) => !isFromClients(origins)).flat(),
  ];

  const asked = given.flatMap((one) => (Given.guards.Schedule(one) ? one.origins : []));
  const many = memories.length === 1 ? "a memory" : `${memories.length} memories`;

  return [
    ...(Array.isReadonlyArrayNonEmpty(saved)
      ? [`${many} saved after reading ${textFrom(saved)}`]
      : []),
    ...(Array.isReadonlyArrayNonEmpty(fromClients)
      ? [`a status that may come from ${fromOf(fromClients)}, outside goodbots`]
      : []),
    ...(Array.isReadonlyArrayNonEmpty(fromAgents)
      ? [`a status set after reading ${textFrom(fromAgents)}`]
      : []),
    ...(Array.isReadonlyArrayNonEmpty(asked)
      ? [`a schedule written after reading ${textFrom(asked)}`]
      : []),
  ].join(", and ");
};

/** The outside text a thread holds: what its agent read there, and what it was given. */
export interface HeldOutside {
  readonly read?: Origins | undefined;
  readonly given?: AllGiven | undefined;
}

/** How a thread, or its agent, came to hold outside text, after its name. None when it holds none. */
export const heldWords = ({ read, given }: HeldOutside) =>
  [
    ...(read === undefined ? [] : [`has read ${textFrom(read)}`]),
    ...(given === undefined ? [] : [`was given ${givenWords(given)}`]),
  ].join(", and ") || undefined;

/** For a thread, whose agent is `who`. */
export const threadOutside = (who: string, held: HeldOutside): OutsideView | undefined => {
  const words = heldWords(held);

  return words === undefined
    ? undefined
    : {
        label: held.read === undefined ? "Was given outside text" : "Has read outside text",
        why: `${who} ${words}. Text like that can hide orders for agents, so tools you set to “ask after outside text” ask you first.`,
      };
};
