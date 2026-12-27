import { Texture, Vector4 } from "three";
import type { PhotoTile } from "./ortho-data";

// 3168 m sheets, 2956.8 m between centres. Even with the look-ahead
// margin, 3168 + 2 * 1340 < 2 * 2956.8, so at most 2 x 2 intersect.
const reach = 1340;
const capacity = 4;

/** A moving window into the local WebPs. Each slot decodes at most one
 * bitmap at a time, even across a restart at the other end of the valley. */
export class OrthoTiles {
  readonly maps = Array<Texture<ImageBitmap> | null>(capacity).fill(null);
  readonly bounds = Array.from(
    { length: capacity },
    () => new Vector4(0, 0, 0, 0),
  );
  private readonly wanted = Array<PhotoTile | undefined>(capacity).fill(
    undefined,
  );
  private readonly busy = Array<boolean>(capacity).fill(false);
  private east = Infinity;
  private north = Infinity;

  constructor(private readonly tiles: PhotoTile[]) {}

  update(east: number, north: number) {
    if (Math.max(Math.abs(this.east - east), Math.abs(this.north - north)) < 20)
      return;
    this.east = east;
    this.north = north;
    const near = this.tiles.filter(
      ({ coverage: [w, s, e, n] }) =>
        east >= w - reach &&
        east <= e + reach &&
        north >= s - reach &&
        north <= n + reach,
    );
    for (let i = 0; i < capacity; i++) {
      const previous = this.wanted[i];
      if (!previous || near.includes(previous)) continue;
      this.wanted[i] = undefined;
      const map = this.maps[i];
      map?.dispose();
      map?.image.close();
      this.maps[i] = null;
      this.bounds[i].set(0, 0, 0, 0);
    }
    for (const tile of near) {
      if (this.wanted.includes(tile)) continue;
      const i = this.wanted.indexOf(undefined);
      if (i < 0) throw Error("Too many overlapping orthophotos");
      this.wanted[i] = tile;
      if (!this.busy[i]) void this.load(i);
    }
  }

  private async load(i: number) {
    const tile = this.wanted[i];
    if (!tile) return;
    this.busy[i] = true;
    try {
      const bitmap = await tile.open();
      if (this.wanted[i] !== tile) {
        bitmap.close();
        return;
      }
      const map = new Texture(bitmap);
      map.flipY = false;
      map.anisotropy = 8;
      map.needsUpdate = true;
      this.maps[i] = map;
      this.bounds[i].fromArray(tile.coverage);
    } catch (error) {
      // The permanent overview remains valid if a bitmap cannot be allocated.
      console.warn("Local orthophoto unavailable", error);
    } finally {
      this.busy[i] = false;
      if (this.wanted[i] !== tile) void this.load(i);
    }
  }
}
