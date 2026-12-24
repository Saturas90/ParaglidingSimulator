import { afterEach, expect, it, vi } from "vitest";
import {
  defaults,
  deviceKey,
  oneDevice,
  type Pad,
  type Profile,
  type Rig,
} from "../src/ui/pad-input";
import {
  loadProfile,
  loadRig,
  saveProfile,
  saveRig,
} from "../src/ui/pad-profile";

const pad: Pad = {
  id: "Twin",
  index: 0,
  mapping: "standard",
  axes: [0.2, 0.3, 0.4],
  buttons: Array.from({ length: 8 }, () => ({ value: 0.5 })),
};
const custom: Profile = {
  left: { source: "a1", zero: 0.8, full: -1, dead: 0.04 },
  right: { source: "a2", zero: -1, full: 0.7, dead: 0.02 },
  weight: { source: "a0", zero: 0.1, negative: -0.9, full: 1, dead: 0.15 },
};
const left: Pad = {
  id: "Grip",
  index: 1,
  mapping: "",
  axes: [0.2],
  buttons: [],
};
const right: Pad = { ...left, index: 2 };
const weight: Pad = { ...left, id: "Seat", index: 3 };
const pads = [left, right, weight];
const rig: Rig = {
  devices: {
    left: deviceKey(left),
    right: deviceKey(right),
    weight: deviceKey(weight),
  },
  profile: {
    left: { ...custom.left, source: "a0" },
    right: { ...custom.right, source: "a0" },
    weight: custom.weight,
  },
};

afterEach(() => vi.unstubAllGlobals());

it("stores only calibration and restores it for the same device layout and slot", () => {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
  });
  expect(loadProfile(pad)).toEqual(defaults(pad));
  expect(entries.size).toBe(0);
  expect(saveProfile(pad, custom)).toBe(true);
  expect([...entries.values()].map((value) => JSON.parse(value))).toEqual([
    custom,
  ]);
  expect(loadProfile({ ...pad, axes: [0, 0, 0] })).toEqual(custom);
  for (const other of [
    { ...pad, id: "Other" },
    { ...pad, index: 1 },
    { ...pad, mapping: "" as const },
    { ...pad, axes: [...pad.axes, 0] },
    { ...pad, buttons: [...pad.buttons, { value: 0 }] },
  ])
    expect(loadProfile(other)).toEqual(defaults(other));
});

it.each([
  "{",
  JSON.stringify({ ...custom, weight: null }),
  JSON.stringify({ ...custom, left: { ...custom.left, dead: "0" } }),
  JSON.stringify({ ...custom, right: custom.left }),
  JSON.stringify({ ...custom, active: true }),
])("ignores invalid stored data without overwriting it (%#)", (stored) => {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem: () => stored, setItem });
  expect(loadProfile(pad)).toEqual(defaults(pad));
  expect(setItem).not.toHaveBeenCalled();
});

it("does not replace a saved profile with an unusable calibration", () => {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { setItem });
  expect(saveProfile(pad, { ...custom, right: custom.left })).toBe(false);
  expect(setItem).not.toHaveBeenCalled();
});

it("falls back on blocked reads and reports failed writes", () => {
  const blocked = () => {
    throw new Error("storage denied");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
  expect(loadProfile(pad)).toEqual(defaults(pad));
  expect(saveProfile(pad, custom)).toBe(false);
  expect(loadRig(pads)).toBeNull();
  expect(saveRig(pads, rig)).toBe(false);
});

it("keeps only the latest multi-device bindings and calibration alongside single-device profiles", () => {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
  });
  expect(saveProfile(pad, custom)).toBe(true);
  expect(loadRig(pads)).toBeNull();
  expect(saveRig(pads, rig)).toBe(true);
  expect(loadRig([weight, { ...right, axes: [-0.5] }, left])).toEqual(rig);

  const mixed = {
    devices: { ...oneDevice(deviceKey(pad)), right: deviceKey(right) },
    profile: { ...custom, right: rig.profile.right },
  };
  expect(saveRig([pad, right], mixed)).toBe(true);
  expect(loadRig([pad, ...pads])).toEqual(mixed);
  expect(loadProfile(pad)).toEqual(custom);
  expect([...entries.values()].map((value) => JSON.parse(value))).toEqual([
    custom,
    mixed,
  ]);
});

it.each([
  { ...right, index: 4 },
  { ...right, id: "Other" },
  { ...right, axes: [0, 0] },
  { ...right, axes: [NaN] },
])(
  "rejects a replaced or unusable handle without overwriting the rig (%#)",
  (replacement) => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify(rig),
      setItem,
    });
    const current = [left, replacement, weight];
    expect(loadRig(current)).toBeNull();
    expect(saveRig(current, rig)).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  },
);

it.each([
  { devices: oneDevice(deviceKey(pad)), profile: custom },
  { ...rig, devices: { ...rig.devices, right: rig.devices.left } },
  {
    ...rig,
    profile: { ...rig.profile, weight: { ...custom.weight, full: 0.1 } },
  },
  { ...rig, active: true },
  { ...rig, devices: { ...rig.devices, spare: deviceKey(pad) } },
  {
    ...rig,
    profile: { ...rig.profile, left: { ...rig.profile.left, sample: 0.2 } },
  },
])(
  "rejects invalid multi-device preferences on read and write (%#)",
  (invalid) => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", {
      getItem: () => JSON.stringify(invalid),
      setItem,
    });
    const available = [pad, ...pads];
    expect(loadRig(available)).toBeNull();
    expect(saveRig(available, invalid)).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  },
);

it("leaves malformed rig data untouched", () => {
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", { getItem: () => "{", setItem });
  expect(loadRig(pads)).toBeNull();
  expect(setItem).not.toHaveBeenCalled();
});
