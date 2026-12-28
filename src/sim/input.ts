import { clamp } from "./math";
// Omitted disturbance on ordinary control traces means a centred axis.
export type Controls = {
  left: number;
  right: number;
  weight: number;
  collapse?: number;
  risers?: number;
  run?: number;
  back?: number;
  turn?: boolean;
  sidestep?: number;
};
export const neutral = () => ({ left: 0, right: 0, weight: 0, collapse: 0 });
export const hz = 120,
  dt = 1 / hz;
export function axis(value: number, zero = 0, range = 1, dead = 0) {
  const n = (value - zero) / range;
  return Math.sign(n) * clamp((Math.abs(n) - dead) / (1 - dead));
}
export class Keys {
  held = new Set<string>();
  values = neutral();
  disturbance: number | null = null;
  turnRequested = false;
  // A handle in the hand sets its channel. Letting go leaves the value to
  // the same rules as a released key.
  grip: Partial<Pick<Controls, "left" | "right" | "weight">> = {};
  // Simple steering: a brake follows its key and eases once released.
  constructor(readonly springs = false) {}
  clear() {
    this.held.clear();
    this.disturbance = null;
    this.turnRequested = false;
    this.grip = {};
    this.values = neutral();
  }
  read() {
    const has = (key: string) => Number(this.held.has(key));
    const approach = (x: number, t: number, rate: number) =>
      x + clamp(t - x, -rate * dt, rate * dt);
    // Keys set the direction of travel. Releasing them holds the exact
    // command, even when the other side is still moving.
    const rate = has("Shift") ? 0.2 : 1.15;
    const brake = (x: number, pull: string, ease: string) => {
      const direction =
        (has(pull) || has("Space")) - (has(ease) || has("KeyS"));
      if (this.springs && !has(pull) && !has("Space"))
        return clamp(x - 1.6 * dt);
      return clamp(x + direction * rate * dt);
    };
    const { left, right, weight, collapse } = this.values;
    const target = has("KeyL") - has("KeyJ");
    const turn = this.turnRequested;
    this.turnRequested = false;
    const risers = has("KeyW"),
      run = has("ArrowUp"),
      sidestep = has("ArrowRight") - has("ArrowLeft");
    return (this.values = {
      left: this.grip.left ?? brake(left, "KeyA", "Digit1"),
      right: this.grip.right ?? brake(right, "KeyD", "Digit3"),
      weight:
        this.grip.weight ?? approach(weight, has("KeyE") - has("KeyQ"), 2),
      collapse: this.disturbance ?? approach(collapse, target, target ? 1 : 4),
      ...(risers || run || sidestep ? { risers, run, sidestep } : {}),
      ...(has("ArrowDown") ? { back: 1 } : {}),
      ...(turn ? { turn } : {}),
    });
  }
}
export class Clock {
  remainder = 0;
  advance(seconds: number, rate: number, step: () => void) {
    this.remainder += seconds * rate * hz;
    const n = Math.floor(this.remainder + 1e-8);
    this.remainder -= n;
    for (let i = 0; i < n; i++) step();
    return this.remainder;
  }
}
