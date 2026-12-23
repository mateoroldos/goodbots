import mark from "@goodbots/ui/brand/mark.svg?raw";
import christmasMark from "@goodbots/ui/brand/mark-christmas.svg?raw";
import wordmark from "@goodbots/ui/brand/wordmark.svg?raw";
import christmasWordmark from "@goodbots/ui/brand/wordmark-christmas.svg?raw";
import { png } from "./png.ts";

type Make = () => Promise<string | Buffer>;

const inks = { "on-light": "#090b0c", "on-dark": "#f9fbfb" };

function markFiles(name: string, svg: string): Array<[string, Make]> {
  return [
    [`${name}.svg`, async () => svg],
    [`${name}.png`, () => png({ svg, scale: 64 })],
    [`${name}-avatar.png`, () => png({ svg, scale: 22, square: { size: 512, fill: "#ffffff" } })],
  ];
}

function wordmarkFiles(name: string, svg: string): Array<[string, Make]> {
  return Object.entries(inks).flatMap(([place, ink]): Array<[string, Make]> => [
    // A file has no page to take its colour from.
    [`${name}-${place}.svg`, async () => svg.replaceAll("currentColor", ink)],
    [`${name}-${place}.png`, () => png({ svg, scale: 20, ink })],
  ]);
}

/** Every file the brand page offers, by the name it is saved under. */
export const files = new Map<string, Make>([
  ...markFiles("goodbots-mark", mark),
  ...wordmarkFiles("goodbots-wordmark", wordmark),
  ...markFiles("goodbots-mark-christmas", christmasMark),
  ...wordmarkFiles("goodbots-wordmark-christmas", christmasWordmark),
]);
