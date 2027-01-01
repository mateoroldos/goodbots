import type { Trouble } from "#lib/channels/bot-trouble.ts";
import type { SettingsPage } from "#lib/settings/settings-pages.ts";
import { cityOf } from "#lib/time/zones.ts";

interface Model {
  readonly isSetUp: boolean;
  readonly name: string;
  /** Whether the last check of it brought no answer. */
  readonly isUnanswered: boolean;
}

interface Source {
  readonly connection: { readonly isOn: boolean } | undefined;
  readonly problems: { readonly length: number };
}

interface Telegram {
  readonly hasBot: boolean;
  readonly bot: { readonly name: string } | undefined;
  readonly why: Trouble | undefined;
  readonly linkedTo: string | undefined;
}

/** What each page of Settings reads, once it is read. */
interface Known {
  /** Your time zone, if `goodbots.yaml` names one. */
  readonly time?: { readonly zone: string | undefined } | undefined;
  readonly model?: Model | undefined;
  readonly sources?: ReadonlyArray<Source> | undefined;
  readonly unread?: { readonly length: number } | undefined;
  readonly telegram?: Telegram | undefined;
  readonly devices?: { readonly length: number } | undefined;
}

type Standing = Readonly<Record<SettingsPage, string | undefined>>;

export const needsYou = "Needs you";

const ofModel = ({ isSetUp, name, isUnanswered }: Model) =>
  !isSetUp ? "Not connected" : isUnanswered ? "Didn’t answer" : name;

const ofTools = (sources: ReadonlyArray<Source>, unread: { readonly length: number }) => {
  if (unread.length > 0 || sources.some(({ problems }) => problems.length > 0)) {
    return needsYou;
  }

  const connections = sources.flatMap(({ connection }) => connection ?? []);
  const used = connections.filter(({ isOn }) => isOn).length;

  if (used > 0) {
    return used === 1 ? "One connection" : `${used} connections`;
  }

  if (connections.length > 0) {
    return "Connections off";
  }

  return sources.length > 0 ? "Your own tools" : "No connections";
};

const ofTelegram = ({ hasBot, bot, why, linkedTo }: Telegram) => {
  // goodbots keeps trying by itself.
  if (why === "unreachable") {
    return "Telegram isn’t answering";
  }

  if (why !== undefined) {
    return needsYou;
  }

  if (!hasBot) {
    return "Not connected";
  }

  if (bot === undefined) {
    return "Connecting…";
  }

  return linkedTo === undefined ? "Phone not linked" : "Telegram";
};

/** How each page of Settings stands, in a word or two that agree with its headline. Nothing for what isn't read yet. */
export const settingsStanding = ({
  time,
  model,
  sources,
  unread,
  telegram,
  devices,
}: Known): Standing => ({
  General: time && (time.zone === undefined ? "No time zone" : `${cityOf(time.zone)} time`),
  Model: model && ofModel(model),
  Tools: sources && unread && ofTools(sources, unread),
  Channels: telegram && ofTelegram(telegram),
  Devices: devices && (devices.length === 1 ? "Only this one" : `${devices.length} signed in`),
});
