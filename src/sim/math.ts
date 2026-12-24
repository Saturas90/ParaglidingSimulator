export type Vec = { x: number; y: number; z: number };
export const v = (x = 0, y = 0, z = 0): Vec => ({ x, y, z });
export const add = (a: Vec, b: Vec, k = 1) =>
  v(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
export const sub = (a: Vec, b: Vec) => add(a, b, -1);
export const scale = (a: Vec, k: number) => v(a.x * k, a.y * k, a.z * k);
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: Vec) => Math.sqrt(dot(a, a));
export const unit = (a: Vec) => scale(a, 1 / (length(a) || 1));
export const mix = (a: Vec, b: Vec, t: number) => add(a, sub(b, a), t);
export const clamp = (n: number, min = 0, max = 1) =>
  Math.max(min, Math.min(max, n));
export const forward = (heading: number) =>
  v(Math.sin(heading), Math.cos(heading));
export const rad = Math.PI / 180;
