import { assert, it } from "@effect/vitest";
import { asDownload } from "./as-download.ts";

it("has a browser save a page you gave an agent, under its name, and never open it", () => {
  const { headers } = asDownload("maría's (page).html", new TextEncoder().encode("<script>"));

  assert.strictEqual(headers.get("content-type"), "application/octet-stream");
  assert.strictEqual(
    headers.get("content-disposition"),
    "attachment; filename*=UTF-8''mar%C3%ADa%27s%20%28page%29.html",
  );
});
