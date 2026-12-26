import type { State } from "./flight";
import { profile } from "./canopy";
import { dt } from "./input";
import { clamp, dot, forward, sub, type Vec } from "./math";

// High in a wingover the pilot is nearly weightless and the upper, outer
// half loses its load first. Some brake on that side keeps it filled.
function unloaded(s: State) {
  const lean = dot(s.supportAxis, forward(s.heading + Math.PI / 2));
  const outer = lean > 0 ? -1 : 1;
  const brake = outer < 0 ? s.canopy.left : s.canopy.right;
  const slack =
    clamp((Math.abs(lean) - 0.72) / 0.2) * clamp((0.75 - s.tension) / 0.3);
  return [outer, s.launch ? 0 : 0.8 * slack * clamp(1 - brake / 0.25)];
}

// Two coupled half-wings. Filling is a fraction, rates are per second.
// The inlet needs forward flow, taut lines and an open leading edge.
// Parameters are game assumptions for the Lago profile.
export function updateInflation(
  s: State,
  pull: number,
  wind: Vec,
  speedFactor: number,
) {
  const cells = s.inflation;
  if (
    s.pilotHit ||
    s.wingHit ||
    (!pull &&
      !s.flow.frontal &&
      !unloaded(s)[1] &&
      cells.left === 1 &&
      cells.right === 1)
  )
    return;
  const air = sub(s.wing.velocity, wind);
  const along =
    dot(air, forward(s.heading)) * Math.cos(s.pitch) +
    air.z * Math.sin(s.pitch);
  const load = clamp(s.tension / 0.65);
  const [folding, slack] = unloaded(s);
  for (const key of ["left", "right"] as const) {
    const sign = key === "left" ? -1 : 1;
    const vent = Math.max(
      s.flow.frontal,
      clamp(sign * pull),
      sign === folding ? slack : 0,
    );
    const fill = cells[key];
    // Turning slows the inside inlet. Relative dynamic pressure is
    // normalised to trim at this loading, with a restricted inlet at deep brake.
    const flow = Math.max(0, along - (sign * s.yawRate * profile.span) / 4);
    const pressure =
      (flow / (profile.trim * speedFactor)) ** 2 *
      (1 - 0.92 * s.canopy[key] ** 2);
    const inflow =
      1.65 * clamp((pressure - 0.18) / 0.82, 0, 1.5) * load * (1 - vent);
    const outflow = (4.2 * vent ** 1.5) / (0.75 + 0.25 * clamp(pressure, 0, 2));
    cells[key] = clamp(fill + dt * (inflow * (1 - fill) - outflow * fill));
  }
}

// A folded half retains some projected fabric. Use this same fraction
// for the brake authority, lift deficit and difference in rolling moment.
export function effectiveArea(fill: number) {
  return 1 - 0.82 * (1 - fill);
}
