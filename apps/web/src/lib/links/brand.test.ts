import { expect, it } from "@effect/vitest";
import { brandOf } from "./brand.ts";

it.each([
  ["https://www.notion.so/rio-1a2b", "notion"],
  ["https://docs.google.com/spreadsheets/d/1/edit", "google-sheets"],
  ["https://docs.google.com/document/d/1/edit", "google-docs"],
  ["https://www.google.com/maps/place/Ipanema", "google-maps"],
  ["https://tomi.atlassian.net/wiki/spaces/RIO", "confluence"],
  ["https://tomi.atlassian.net/browse/RIO-1", "jira"],
  ["https://tomi.notion.site/rio-1a2b", undefined],
  ["https://www.google.com/search?q=maps", undefined],
  ["https://github.com.example.org/", undefined],
  ["https://notgithub.com/", undefined],
  ["https://example.org/github.com", undefined],
  ["http://localhost:3000/", undefined],
])("knows the service at %s as %s", (url, name) => {
  expect(brandOf(url)?.name).toBe(name);
});
