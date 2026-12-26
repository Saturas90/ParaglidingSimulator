import { axis, type Controls } from "../sim/input";
import { clamp } from "../sim/math";

export type Pad = Pick<Gamepad, "id" | "index" | "mapping" | "axes"> & {
  buttons: readonly Pick<GamepadButton, "value">[];
};
export const channels = ["left", "right", "weight"] as const;
export const minTravel = 0.05;
export type Channel = (typeof channels)[number];
export type Binding = {
  source: string;
  zero: number;
  full: number;
  negative?: number;
  dead: number;
};
export type Profile = Record<Channel, Binding>;
export type Rig = { devices: Record<Channel, string>; profile: Profile };

// Two handles of the same model can expose identical names and axis numbers.
// The API index distinguishes them while connected, not across USB reordering.
export const deviceKey = (p: Pad) =>
  JSON.stringify([p.index, p.id, p.mapping, p.axes.length, p.buttons.length]);

export function oneDevice(id: string): Rig["devices"] {
  return { left: id, right: id, weight: id };
}

export function binding(channel: Channel, source: string): Binding {
  return channel === "weight"
    ? { source, zero: 0, negative: -1, full: 1, dead: 0.1 }
    : { source, zero: 0, full: 1, dead: 0.03 };
}

export function defaults(pad: Pad): Profile {
  // Standard triggers expose continuous button values, not the pressed bit.
  const standard = pad.mapping === "standard";
  return {
    left: binding("left", standard ? "b6" : "a1"),
    right: binding("right", standard ? "b7" : "a2"),
    weight: binding("weight", "a0"),
  };
}

// A USB handle commonly exposes just one axis, also numbered 0 on the
// second device. A gamepad may provide one channel alongside other devices.
export function initialBinding(
  pad: Pad,
  channel: Channel,
  source?: string,
): Binding {
  if (channel === "weight" || pad.mapping === "standard")
    return source ? binding(channel, source) : defaults(pad)[channel];
  const b = binding(channel, source ?? (pad.axes.length ? "a0" : "b0"));
  if (b.source.startsWith("a")) b.zero = -1;
  return b;
}

export function raw(pad: Pad, source: string) {
  const i = Number(source.slice(1));
  if (source === "a" + i) return pad.axes[i];
  if (source === "b" + i) return pad.buttons[i]?.value;
}

// Each side has its own travel. Capturing the ends in reverse order
// also accommodates inverted sensors without a separate inversion flag.
export function calibrated(pad: Pad, channel: Channel, b: Binding) {
  const { source, zero, full, negative, dead } = b;
  const value = raw(pad, source);
  const weight = channel === "weight";
  const minimum = source.startsWith("b") ? 0 : -1;
  if (
    value === undefined ||
    (weight && minimum === 0) ||
    ![value, zero, full, ...(weight ? [negative] : [])].every(
      (n) => typeof n === "number" && n >= minimum && n <= 1,
    ) ||
    !(dead >= 0 && dead <= 0.4) ||
    Math.abs(full - zero) < minTravel
  )
    return null;
  if (weight) {
    if (
      negative === undefined ||
      Math.abs(negative - zero) < minTravel ||
      (negative - zero) * (full - zero) >= 0
    )
      return null;
    if ((value - zero) * (negative - zero) > 0)
      return -axis(value, zero, negative - zero, dead);
  }
  return clamp(axis(value, zero, full - zero, dead));
}

export function controls(
  pad: Pad,
  profile: Profile,
): Pick<Controls, Channel> | null {
  return rigControls([pad], { devices: oneDevice(deviceKey(pad)), profile });
}

export function hasDuplicate({ devices, profile }: Rig) {
  return channels.some((c, i) =>
    channels
      .slice(0, i)
      .some(
        (other) =>
          devices[c] === devices[other] &&
          profile[c].source === profile[other].source,
      ),
  );
}

// Resolve all three channels against a single poll. A missing or invalid
// channel invalidates the whole sample rather than retaining stale values.
export function rigControls(
  pads: readonly Pad[],
  rig: Rig,
): Pick<Controls, Channel> | null {
  if (hasDuplicate(rig)) return null;
  const byKey = new Map(pads.map((p) => [deviceKey(p), p]));
  const read = (channel: Channel) => {
    const pad = byKey.get(rig.devices[channel]);
    return pad ? calibrated(pad, channel, rig.profile[channel]) : null;
  };
  const left = read("left");
  const right = read("right");
  const weight = read("weight");
  return left === null || right === null || weight === null
    ? null
    : { left, right, weight };
}
