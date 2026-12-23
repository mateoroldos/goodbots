import sharp from "sharp";

interface Drawing {
  svg: string;
  /** How many image pixels one pixel of the art takes: a whole number, so its edges stay sharp. */
  scale: number;
  /** The colour of the wordmark's letters. */
  ink?: string;
  /** Centres the art on a filled square of this size, for a place that shows no transparency. */
  square?: { size: number; fill: string };
}

export async function png({ svg, scale, ink = "#090b0c", square }: Drawing): Promise<Buffer> {
  const [, , width, height] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? "").split(" ").map(Number);

  if (width === undefined || height === undefined) {
    throw new Error("The drawing has no viewBox.");
  }

  const size = `width="${width * scale}" height="${height * scale}" color="${ink}"`;

  const art = await sharp(Buffer.from(svg.replace("<svg", `<svg ${size}`)))
    .png()
    .toBuffer();

  if (square === undefined) {
    return art;
  }

  const { size: side, fill } = square;

  return sharp({ create: { width: side, height: side, channels: 4, background: fill } })
    .composite([{ input: art }])
    .png()
    .toBuffer();
}

/** An .ico that holds one PNG of up to 255 pixels a side. */
export function ico(image: Buffer, side: number): Buffer {
  const header = Buffer.alloc(22);

  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header.writeUInt8(side, 6);
  header.writeUInt8(side, 7);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(image.length, 14);
  header.writeUInt32LE(header.length, 18);

  return Buffer.concat([header, image]);
}
