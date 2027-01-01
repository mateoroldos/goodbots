import { resolve } from "$app/paths";
import BrainIcon from "phosphor-svelte/lib/BrainIcon";
import ChatCircleIcon from "phosphor-svelte/lib/ChatCircleIcon";
import DevicesIcon from "phosphor-svelte/lib/DevicesIcon";
import GearSixIcon from "phosphor-svelte/lib/GearSixIcon";
import PlugIcon from "phosphor-svelte/lib/PlugIcon";

/** What you set up once. */
export const settingsPages = [
  { title: "General", href: resolve("/general"), Icon: GearSixIcon },
  { title: "Model", href: resolve("/model"), Icon: BrainIcon },
  { title: "Tools", href: resolve("/tools"), Icon: PlugIcon },
  { title: "Channels", href: resolve("/channels"), Icon: ChatCircleIcon },
  { title: "Devices", href: resolve("/devices"), Icon: DevicesIcon },
] as const;

export type SettingsPage = (typeof settingsPages)[number]["title"];
