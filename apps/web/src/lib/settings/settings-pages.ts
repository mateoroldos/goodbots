import { resolve } from "$app/paths";
import BrainIcon from "phosphor-svelte/lib/BrainIcon";
import ChatCircleIcon from "phosphor-svelte/lib/ChatCircleIcon";
import CircleHalfIcon from "phosphor-svelte/lib/CircleHalfIcon";
import DevicesIcon from "phosphor-svelte/lib/DevicesIcon";
import PlugIcon from "phosphor-svelte/lib/PlugIcon";

/** What you set up once. */
export const settingsPages = [
  { title: "Model", href: resolve("/model"), Icon: BrainIcon },
  { title: "Tools", href: resolve("/tools"), Icon: PlugIcon },
  { title: "Channels", href: resolve("/channels"), Icon: ChatCircleIcon },
  { title: "Devices", href: resolve("/devices"), Icon: DevicesIcon },
  { title: "Appearance", href: resolve("/appearance"), Icon: CircleHalfIcon },
] as const;

export type SettingsPage = (typeof settingsPages)[number]["title"];
