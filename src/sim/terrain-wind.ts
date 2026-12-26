import type { Terrain } from "./area";
import { add, clamp, scale, v, type Vec } from "./math";

// Reduced terrain flow for the game. Distances are in metres and the
// incoming horizontal velocity is the undisturbed wind above the surface.
const fetches = [32, 64, 112, 180, 280, 420, 620, 880];

export function terrainWind(
  world: Terrain,
  p: Vec,
  wind: Vec,
  time: number,
  seed: number,
) {
  const speed = Math.hypot(wind.x, wind.y);
  if (!speed) return { wind, lee: 0 };
  const height = (x: number, y: number) => world.surface(x, y).height;
  const ground = height(p.x, p.y);
  const agl = Math.max(0, p.z - ground);
  // Average the slope over several triangles. Higher streamlines respond
  // to a wider area. The gradient is relative to terrain, never sea level.
  const radius = 38 + 0.36 * agl;
  const dx =
    (height(p.x + radius, p.y) - height(p.x - radius, p.y)) / (2 * radius);
  const dy =
    (height(p.x, p.y + radius) - height(p.x, p.y - radius)) / (2 * radius);
  const along = v(wind.x / speed, wind.y / speed);
  const cross = v(-along.y, along.x);
  // Look back along the actual wind, including gust veer. An obstruction
  // casts a wake even on flat ground beyond the descending face.
  let shadow = 0;
  for (const distance of fetches) {
    const rise =
      height(p.x - distance * along.x, p.y - distance * along.y) - ground;
    if (rise <= 0) continue;
    const blockage = clamp(rise / (0.25 * distance));
    const reach = Math.exp(-distance / 500 - agl / (9 + 1.15 * rise));
    shadow = Math.max(shadow, blockage * reach);
  }
  const gradient = 1 - 0.32 * Math.exp(-agl / 14);
  const local = speed * gradient * (1 - 0.55 * shadow);
  // Project the wind onto the smoothed tangent plane near the surface.
  // This diverts oblique flow along the slope and produces signed lift.
  const projection = (along.x * dx + along.y * dy) / (1 + dx * dx + dy * dy);
  const vertical = local * projection * Math.exp(-agl / 195);
  const flow = add(scale(along, local), v(-dx, -dy, 1), vertical);
  flow.z += wind.z;
  const lee = speed * shadow;
  if (!lee) return { wind: flow, lee };

  // Keep the waves in world space so gusts that change direction cannot
  // rotate the pattern around the map origin. Both wing halves can see
  // different impulses even when the centre stays still.
  const { x, y } = p;
  const a = 0.19 * x + 0.11 * y + 0.12 * p.z + seed - 0.89 * time;
  const b = 0.37 * x - 0.35 * y - 0.21 * p.z - 2.8 * time + seed * 3;
  const c = 0.085 * x + 0.24 * y - 0.5 * time - seed;
  const rough = add(
    flow,
    along,
    lee * (0.18 * Math.sin(a) + 0.11 * Math.sin(b)),
  );
  const result = add(
    rough,
    cross,
    lee * (0.26 * Math.cos(c) + 0.16 * Math.sin(b)),
  );
  result.z +=
    lee * (0.34 * Math.cos(a) + 0.22 * Math.cos(b) + 0.17 * Math.sin(c));
  return { wind: result, lee };
}
