import { readFile, writeFile } from "node:fs/promises";
import { loadArea, type Terrain } from "../src/sim/area";
import { slopeActivity, slopeAt } from "../src/sim/thermal-day";

// Place the triggers of the sustained thermals and store them with the area.
// Named sites come from the text, the others from the shape of the terrain.
// Reproducible game data, no observations. Run again after an area import.
type Site = {
  name: string;
  strength: number;
  at?: [number, number];
  near?: [number, number];
  facing?: number;
};
type Plan = {
  hour: number;
  tops: [number, number][];
  spacing: number;
  strongest: number;
  sites: Site[];
};
const plans: Record<string, Plan> = JSON.parse(
  await readFile("tools/thermals.json", "utf8"),
);
// How far a point stands out above its surroundings, in metres.
function prominence(w: Terrain, x: number, y: number, reach: number) {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6,
      r = i % 2 ? reach : reach / 2;
    sum += w.surface(x + r * Math.sin(a), y + r * Math.cos(a)).height;
  }
  return w.surface(x, y).height - sum / 12;
}
const best = (w: Terrain, x: number, y: number) =>
  Math.max(...slopeActivity(slopeAt(w, x, y).normal, w.area.origin));

for (const name of process.argv.slice(2).length
  ? process.argv.slice(2)
  : Object.keys(plans)) {
  const { hour, tops, spacing, strongest, sites } = plans[name];
  const root = "public/areas/" + name + "/";
  const data = JSON.parse(await readFile(root + "area.json", "utf8"));
  delete data.day;
  const w = await loadArea(
    data,
    async (file) => new Uint8Array(await readFile(root + file)).buffer,
  );
  const triggers: { name?: string; at: [number, number]; strength: number }[] =
    [];
  const free = (x: number, y: number, gap: number) =>
    triggers.every(({ at }) => Math.hypot(at[0] - x, at[1] - y) >= gap);
  for (const site of sites) {
    let at = site.at;
    if (!at) {
      const [cx, cy] = site.near!;
      const facing = (site.facing! * Math.PI) / 180;
      let top = -Infinity;
      for (let x = cx - 450; x <= cx + 450; x += 30)
        for (let y = cy - 450; y <= cy + 450; y += 30) {
          const slope = slopeAt(w, x, y);
          if (slope.grade < 0.35 || w.surface(x, y).water) continue;
          const aim =
            (-slope.east * Math.sin(facing) - slope.north * Math.cos(facing)) /
            slope.grade;
          if (aim < 0.6 || !free(x, y, 450)) continue;
          const value =
            aim +
            Math.min(1, prominence(w, x, y, 210) / 90) -
            Math.hypot(x - cx, y - cy) / 1200;
          if (value > top) {
            top = value;
            at = [x, y];
          }
        }
      if (!at) throw Error("No slope for " + site.name);
    }
    triggers.push({ name: site.name, at, strength: site.strength });
  }
  const grid = w.grids.at(-1)!;
  const candidates: { x: number; y: number; value: number; relief: number }[] =
    [];
  const margin = 900,
    step = 120;
  for (let j = margin / step; j < (grid.ny * grid.step - margin) / step; j++)
    for (
      let i = margin / step;
      i < (grid.nx * grid.step - margin) / step;
      i++
    ) {
      const x = grid.x + i * step,
        y = grid.y + j * step;
      if (w.surface(x, y).water) continue;
      const slope = slopeAt(w, x, y);
      const relief = prominence(w, x, y, 300);
      if (slope.grade < 0.2 || slope.grade > 1.6 || relief < 14) continue;
      const active = best(w, x, y);
      if (active < 0.45) continue;
      candidates.push({
        x,
        y,
        relief,
        value: active + Math.min(0.5, relief / 260),
      });
    }
  candidates.sort((a, b) => b.value - a.value);
  for (const { x, y, relief } of candidates) {
    if (triggers.length >= 150) break;
    if (!free(x, y, spacing)) continue;
    // Many weak thermals, some good ones. Prominent shoulders do better.
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    const luck = n - Math.floor(n);
    const share = 0.6 * luck + 0.4 * Math.min(1, relief / 120);
    triggers.push({
      at: [Math.round(x), Math.round(y)],
      strength: Number((0.8 + (strongest - 0.8) * share ** 2.2).toFixed(1)),
    });
  }
  data.day = { hour, tops, triggers };
  await writeFile(root + "area.json", JSON.stringify(data, null, 2) + "\n");
  console.log(
    name,
    triggers.length,
    "triggers",
    candidates.length,
    "candidates",
  );
  const strengths = triggers.map((t) => t.strength).sort((a, b) => a - b);
  console.log(
    "strength",
    strengths[0],
    strengths[Math.floor(strengths.length / 2)],
    strengths.at(-1),
  );
  for (const t of triggers.slice(0, sites.length)) {
    const [x, y] = t.at;
    const slope = slopeAt(w, x, y);
    const facing = (Math.atan2(-slope.east, -slope.north) * 180) / Math.PI;
    console.log(
      t.name,
      t.at,
      Math.round(w.surface(x, y).height) + " m",
      Math.round((facing + 360) % 360) + "°",
      slopeActivity(slope.normal, w.area.origin)
        .filter((_, i) => i % 2 === 0)
        .map((n) => n.toFixed(1))
        .join(" "),
    );
  }
}
