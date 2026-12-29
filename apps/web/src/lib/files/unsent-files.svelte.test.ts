import { FileId, maxFileBytes } from "@goodbots/domain/file";
import { assert, it } from "vitest";
import { UnsentFiles } from "./unsent-files.svelte.ts";

const id = FileId.fromUuid("0193a000-0000-7000-8000-000000000001");

const keep = async ({ file: { name } }: { readonly file: File }) => {
  if (name === "lost.jpg") {
    throw new TypeError("Failed to fetch");
  }

  return name === "trip.heic"
    ? { _tag: "Refused" as const, why: "trip.heic wasn’t added: save it as a JPEG." }
    : { _tag: "Added" as const, id, isPicture: true };
};

const file = (name: string, size = 1) => new File([new Uint8Array(size)], name);

it("keeps the files goodbots took, and says of each other why it isn't there", async () => {
  const files = new UnsentFiles(keep);

  await files.add([
    file("roof.jpg"),
    file("trip.heic"),
    file("lost.jpg"),
    file("huge.jpg", maxFileBytes + 1),
  ]);

  assert.deepStrictEqual(
    files.all.map(({ name, id }) => ({ name, id })),
    [{ name: "roof.jpg", id }],
  );
  assert.deepStrictEqual(files.refused, [
    "trip.heic wasn’t added: save it as a JPEG.",
    "lost.jpg wasn’t added. Couldn't reach goodbots. Add it again once you're back online.",
    "huge.jpg wasn’t added: it’s too large. A file can have 20 MB, and a picture 100 megapixels. Add a smaller copy.",
  ]);
});

it("takes ten files, and says in one line which were too many", async () => {
  const files = new UnsentFiles(keep);

  await files.add(Array.from({ length: 11 }, (_, n) => file(`${n + 1}.jpg`)));

  assert.strictEqual(files.all.length, 10);
  assert.deepStrictEqual(files.refused, ["11.jpg wasn’t added: a message holds 10 files at most."]);

  await files.add([file("12.jpg"), file("13.jpg")]);

  assert.deepStrictEqual(files.refused, [
    "2 files weren’t added: a message holds 10 files at most.",
  ]);
});

it("sends each file for the agent the message is to", async () => {
  const asked: Array<string | undefined> = [];

  const files = new UnsentFiles((given) => {
    asked.push(given.agentId);

    return keep(given);
  });

  await files.add([file("memo.ogg"), file("roof.jpg")], "nina");

  assert.deepStrictEqual(asked, ["nina", "nina"]);
});

it("a file taken off while it is on its way stays off", async () => {
  const files = new UnsentFiles(keep);
  const adding = files.add([file("roof.jpg"), file("wall.jpg")]);

  assert.isTrue(files.isAdding);

  for (const { key } of files.all) {
    files.takeOff(key);
  }

  await adding;

  assert.deepStrictEqual(files.all, []);
  assert.isFalse(files.isAdding);
});
