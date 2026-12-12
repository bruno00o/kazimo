import { readFileSync } from "node:fs";
import { join } from "node:path";
import type Resource from "../Resource";

export interface StubFont {
  readonly name: string;
  readonly ascent: number;
  readonly height: number;
  readonly advances: ReadonlyMap<number, number>;
}

const ASSETS = join(import.meta.dir, "..", "..", "..", "build", "assets");

export default function parseBMF(resource: Resource): StubFont {
  const name = resource.name.replace(/\.bf4$/, "");
  const bytes = readFileSync(join(ASSETS, `${name}.fnt`));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const advances = new Map<number, number>();
  let height = 0;
  let ascent = 0;
  let offset = 4;
  while (offset < bytes.length) {
    const kind = bytes[offset];
    const size = view.getUint32(offset + 1, true);
    const body = offset + 5;
    if (kind === 2) {
      height = view.getUint16(body, true);
      ascent = view.getUint16(body + 2, true);
    }
    if (kind === 4) {
      for (let at = body; at < body + size; at += 20) advances.set(view.getUint32(at, true), view.getInt16(at + 16, true));
    }
    offset = body + size;
  }
  return { name, ascent, height, advances };
}
