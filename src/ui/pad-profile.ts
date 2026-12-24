import { z } from "zod";
import {
  controls,
  defaults,
  rigControls,
  type Pad,
  type Profile,
  type Rig,
} from "./pad-input";

const brake = z.strictObject({
  source: z.string(),
  zero: z.number(),
  full: z.number(),
  dead: z.number(),
});
const calibration = z.strictObject({
  left: brake,
  right: brake,
  weight: brake.extend({ negative: z.number() }),
});
const rigKey = "gamepad:rig";
const rigSchema = z.strictObject({
  devices: z.strictObject({
    left: z.string(),
    right: z.string(),
    weight: z.string(),
  }),
  profile: calibration,
});

function key(pad: Pad) {
  return (
    "gamepad:" +
    JSON.stringify([
      pad.id,
      pad.mapping,
      pad.axes.length,
      pad.buttons.length,
      pad.index,
    ])
  );
}

function validated(pad: Pad, value: unknown) {
  const result = calibration.safeParse(value);
  return result.success && controls(pad, result.data) ? result.data : null;
}

export function loadProfile(pad: Pad): Profile {
  try {
    const stored = localStorage.getItem(key(pad));
    if (stored !== null)
      return validated(pad, JSON.parse(stored)) ?? defaults(pad);
  } catch {
    // Storage can be unavailable or contain malformed JSON.
  }
  return defaults(pad);
}

export function saveProfile(pad: Pad, profile: Profile): boolean {
  try {
    const valid = validated(pad, profile);
    if (!valid) return false;
    localStorage.setItem(key(pad), JSON.stringify(valid));
    return true;
  } catch {
    return false;
  }
}

function validatedRig(pads: readonly Pad[], value: unknown): Rig | null {
  const result = rigSchema.safeParse(value);
  if (!result.success) return null;
  const rig = result.data;
  if (new Set(Object.values(rig.devices)).size < 2) return null;
  return rigControls(pads, rig) ? rig : null;
}

export function loadRig(pads: readonly Pad[]): Rig | null {
  try {
    const stored = localStorage.getItem(rigKey);
    return stored === null ? null : validatedRig(pads, JSON.parse(stored));
  } catch {
    return null;
  }
}

export function saveRig(pads: readonly Pad[], rig: Rig): boolean {
  try {
    const valid = validatedRig(pads, rig);
    if (!valid) return false;
    localStorage.setItem(rigKey, JSON.stringify(valid));
    return true;
  } catch {
    return false;
  }
}
