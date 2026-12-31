import { assert, it } from "vitest";
import { settingsStanding } from "./settings-standing.ts";

const model = { isSetUp: true, name: "Anthropic", isUnanswered: false };
const own = { connection: undefined, problems: [] };
const on = { connection: { isOn: true }, problems: [] };
const off = { connection: { isOn: false }, problems: [] };
const bot = { username: "my_bot", name: "My bot" };
const telegram = { hasBot: true, bot, why: undefined, linkedTo: "Ada" };

it.each([
  ["General", { time: { zone: "America/Argentina/Buenos_Aires" } }, "Buenos Aires time"],
  ["General", { time: { zone: undefined } }, "No time zone"],
  ["General", {}, undefined],
  ["Model", { model }, "Anthropic"],
  ["Model", { model: { ...model, isSetUp: false } }, "Not connected"],
  ["Model", { model: { ...model, isUnanswered: true } }, "Didn’t answer"],
  ["Tools", { sources: [], unread: [] }, "No connections"],
  ["Tools", { sources: [own], unread: [] }, "Your own tools"],
  ["Tools", { sources: [own, off], unread: [] }, "Connections off"],
  ["Tools", { sources: [on, off], unread: [] }, "One connection"],
  ["Tools", { sources: [on, on], unread: [] }, "2 connections"],
  ["Tools", { sources: [on, { ...own, problems: ["Broken"] }], unread: [] }, "Needs you"],
  ["Tools", { sources: [on], unread: ["A line"] }, "Needs you"],
  ["Tools", { sources: [on] }, undefined],
  ["Channels", { telegram }, "Telegram"],
  ["Channels", { telegram: { ...telegram, linkedTo: undefined } }, "Phone not linked"],
  ["Channels", { telegram: { ...telegram, bot: undefined } }, "Connecting…"],
  ["Channels", { telegram: { ...telegram, hasBot: false, bot: undefined } }, "Not connected"],
  ["Channels", { telegram: { ...telegram, why: "unreachable" } }, "Telegram isn’t answering"],
  ["Channels", { telegram: { ...telegram, why: "blocked" } }, "Needs you"],
  ["Devices", { devices: [1] }, "Only this one"],
  ["Devices", { devices: [1, 2] }, "2 signed in"],
] as const)("%s: %j stands as %s", (page, known, says) => {
  assert.strictEqual(settingsStanding(known)[page], says);
});
