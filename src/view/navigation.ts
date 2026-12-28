import { profile } from "../sim/canopy";
import { rad, type Vec } from "../sim/math";
import type { Frame, TrackPoint } from "../sim/session";
import type de from "../ui/de.json";
import type { Checkpoint } from "../sim/cross-country";

export type Navigation = {
  track: readonly TrackPoint[];
  assistant?: typeof de.thermalLabels;
  thermals: boolean;
  near: boolean;
  mass: number;
  course?: {
    // A free flight has no fixed target, only the landing field.
    target?: Checkpoint;
    label: string;
    time: string;
    chart: boolean;
    path?: readonly Checkpoint[];
  };
};

type Position = Pick<Vec, "x" | "y">;
export function mapView(p: Position, target: Position, near: boolean) {
  const east = target.x - p.x,
    north = target.y - p.y;
  // Leave room for the vario, north arrow and scale. Quantise the sampling
  // distance so a moving pilot can reuse the same terrain raster.
  const need = Math.max(Math.abs(east) / 390, Math.abs(north) / 208);
  const overview = Math.max(1, Math.ceil(need));
  const m = near ? Math.min(1.5, overview / 2) : overview;
  const x = near ? p.x : p.x + east / 2;
  const y = near ? p.y : p.y + north / 2;
  const project = (point: Position) => ({
    x: 256 + (point.x - x) / m,
    y: 225 - (point.y - y) / m,
  });
  const centre = project(target);
  const offscreen =
    centre.x < 0 || centre.x > 512 || centre.y < 0 || centre.y > 450;
  const edge = offscreen
    ? Math.max(
        1,
        Math.abs(east) / (211 * m),
        Math.abs(north) / (north > 0 ? 104 * m : 125 * m),
      )
    : 1;
  return {
    x,
    y,
    m,
    project,
    flag: offscreen
      ? project({ x: p.x + east / edge, y: p.y + north / edge })
      : centre,
    offscreen,
  };
}

// Direct glide at trim, with constant horizontal wind. First use the
// airspeed needed to cancel crosswind, then project the remainder along track.
export function arrivalHeight(
  s: Pick<Frame, "p" | "wind" | "airborne">,
  target: Vec,
  mass: number,
) {
  if (!s.airborne) return null;
  const east = target.x - s.p.x,
    north = target.y - s.p.y;
  const range = Math.hypot(east, north);
  const height = s.p.z - target.z;
  if (range < 0.5) return Math.round(height);
  const factor = Math.sqrt(mass / 85);
  const along = (east * s.wind.x + north * s.wind.y) / range;
  const cross = (north * s.wind.x - east * s.wind.y) / range;
  const remaining = (profile.trim * factor) ** 2 - cross ** 2;
  if (remaining < 0) return null;
  const speed = along + Math.sqrt(remaining);
  if (speed < 0.05) return null;
  return Math.round(height - (profile.sink * factor * range) / speed);
}

export function mapWind(wind: Vec) {
  const speed = Math.hypot(wind.x, wind.y);
  return {
    speed: speed.toFixed(1),
    from:
      speed < 0.05
        ? null
        : (Math.round(Math.atan2(-wind.x, -wind.y) / rad) + 360) % 360,
  };
}
