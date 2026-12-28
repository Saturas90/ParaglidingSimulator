import {
  atCanopy,
  sampleAir,
  sampleAtmosphere,
  calm,
  type Weather,
} from "./air";
import { contains, fixedStart, landingStart, type Terrain } from "./area";
import { dt, type Controls } from "./input";
import {
  add,
  clamp,
  dot,
  forward,
  length,
  mix,
  scale,
  sub,
  unit,
  v,
  type Vec,
} from "./math";
import {
  foil,
  profile,
  updateSupport,
  wingPose,
  wings,
  type Wing,
} from "./canopy";
import { effectiveArea, updateInflation } from "./collapse";
import {
  initialFlow,
  manoeuvreForce,
  established,
  updateFlow,
} from "./manoeuvres";
import { rotationForce, updateRotation } from "./rotation";
import { groundStep, laidOut } from "./launch";
export type Body = { p: Vec; velocity: Vec };
export type Contact = {
  body: "pilot" | "wing";
  tick: number;
  position: Vec;
  water: boolean;
  normalSpeed: number;
  tangentSpeed: number;
  bank: number;
  pitch: number;
};
export type Scenario = "flight" | "approach" | "landing" | "launch" | "reverse";
export function initial(
  world: Terrain,
  scenario: Scenario,
  weather: Weather = calm(),
  load = { pilot: 75, equipment: 10 },
  wingClass: Wing = "B",
) {
  const onGround = scenario === "launch" || scenario === "reverse";
  const { p, heading } =
      scenario === "landing"
        ? landingStart(world.area, weather.wind)
        : fixedStart(world.area.scenarios[onGround ? "flight" : scenario]),
    factor = Math.sqrt((load.pilot + load.equipment) / 85);
  if (onGround) p.z = world.surface(p.x, p.y).height;
  const ground = onGround ? laidOut(p, heading, world) : null;
  const wing = ground?.wing ?? add(p, v(0, 0, profile.line));
  const air = sampleAir(weather, atCanopy(weather) ? wing : p, 0, world);
  if (ground) {
    if (scenario === "reverse") ground.launch.turn = Math.PI;
    ground.launch.meanHeadwind = -dot(air, forward(heading));
  }
  const velocity = ground
    ? v()
    : add(
        add(
          scale(forward(heading), profile.trim * factor),
          v(0, 0, -profile.sink * factor),
        ),
        air,
      );
  return {
    format: 1,
    model: "lago/13",
    area: ref(world.area),
    task: ref(world.area.task),
    profile: ref(profile),
    wingClass,
    scenario,
    launch: ground?.launch ?? null,
    runDistance: 0,
    takeoffTick: ground ? null : 0,
    dt,
    tick: 0,
    weather,
    load,
    pilot: { p, velocity },
    wing: { p: wing, velocity },
    supportAxis: ground?.axis ?? v(0, 0, 1),
    twist: 0,
    heading,
    roll: ground?.roll ?? 0,
    rollRate: 0,
    pitch: ground?.pitch ?? 0,
    pitchRate: 0,
    yawRate: 0,
    canopy: { left: 0, right: 0, weight: 0 },
    flow: initialFlow(),
    // Thermal lift at each half of the wing during the previous tick.
    updraft: null as { left: number; right: number } | null,
    inflation: { left: ground ? 0 : 1, right: ground ? 0 : 1 },
    tension: ground ? 0 : 1,
    fill: 1,
    pilotHit: null as Contact | null,
    wingHit: null as Contact | null,
    finished: false,
    outside: false,
  };
}
function ref(x: { id: string; version: number }) {
  return x.id + "@" + x.version;
}
export type State = ReturnType<typeof initial>;
const g = 9.81,
  f = profile.wingFraction;
// Net acceleration of the coupled centre of mass, in still-air polar coordinates.
function aerodynamic(s: State, input: Controls, wind: Vec, windBank: number) {
  const c = s.canopy,
    speedFactor = Math.sqrt((s.load.pilot + s.load.equipment) / 85);
  const symmetric = Math.min(c.left, c.right);
  const deeper = Math.max(c.left, c.right),
    weight = c.weight;
  respond(s, input);
  const relative = updateFlow(s, wind, speedFactor);
  updateInflation(s, input.collapse ?? 0, wind, speedFactor);
  const side = Math.sign(c.right - c.left);
  const loadingRate =
    (Math.max(c.left, c.right) - deeper + side * (c.weight - weight)) / dt;
  updateRotation(s, relative.air, relative.wingAir, speedFactor, loadingRate);
  const { spin, sat, spiral } = s.flow;
  const left = effectiveArea(s.inflation.left),
    right = effectiveArea(s.inflation.right),
    imbalance = left - right,
    loss = 1 - (left + right) / 2;
  const brake = (c.left * left + c.right * right) / 2,
    steer = c.right * right - c.left * left;
  // An established spiral holds its bank whatever the brakes do.
  const settled = established(s);
  const rollDemand = clamp(
    (0.3 * steer + 0.35 * steer ** 3 + 0.33 * c.weight) *
      (1 - 0.6 * spiral * settled) +
      (1.1 * clamp(s.yawRate / 0.4, -1, 1) * settled +
        0.7 * side * (1 - settled)) *
        spiral +
      0.91 * imbalance +
      windBank * Math.min(left, right),
    -1.22,
    1.22,
  );
  const bank = rollDemand * (1 - Math.abs(spin)) + 0.1 * spin;
  s.rollRate +=
    ((bank - s.roll) * profile.rollSpring - s.rollRate * profile.rollDamping) *
    dt;
  s.roll += s.rollRate * dt;
  const air = relative.air,
    speed = Math.hypot(air.x, air.y);
  const pitchDemand =
    0.06 * brake +
    (0.15 * (speed - profile.trim * speedFactor)) / profile.trim -
    0.16 * s.roll ** 2 -
    0.32 * loss;
  s.pitchRate +=
    ((pitchDemand - s.pitch) * profile.pitchSpring -
      s.pitchRate * profile.pitchDamping) *
    dt;
  s.pitch += s.pitchRate * dt;
  const load = 1 / Math.cos(clamp(s.roll, -1.24, 1.24));
  const turn =
    (((g * Math.tan(s.roll)) / Math.max(6, speed)) *
      (1 - 0.65 * s.flow.transfer) +
      0.28 * imbalance) *
    (1 - s.flow.separation - s.flow.parachutal);
  const yaw =
    (turn * (1 - Math.abs(spin)) + (2.45 * spin) / speedFactor) *
      (1 - Math.abs(sat)) +
    (2.05 * sat) / speedFactor;
  // A wing swinging fast to one side turns into its own sideslip. Small
  // swings keep the flight line. Large ones swing round into the pitch axis.
  const slip =
    dot(relative.wingAir, forward(s.heading + Math.PI / 2)) /
    Math.max(6, speed);
  const vane =
    profile.weathercock *
    slip *
    clamp(1.6 * Math.abs(slip)) *
    (1 - Math.abs(spin)) *
    (1 - Math.abs(sat)) *
    (1 - spiral);
  // The airborne yaw moment stops driving the two bodies after contact.
  const yawDemand = s.wingHit || s.pilotHit ? 0 : yaw + vane;
  s.yawRate += (yawDemand - s.yawRate) * 2.5 * dt;
  s.heading += s.yawRate * dt;
  const target =
    (profile.trim - profile.brakeDrag * brake - 1.6 * brake ** 4) *
    speedFactor *
    Math.sqrt(load);
  const flare =
    clamp((Math.min(c.left, c.right) - symmetric) / dt, -1, 1) *
    clamp(speed / 9) *
    Math.min(left, right);
  const sink =
    (profile.sink -
      0.4 * brake +
      1.04 * brake ** 3 +
      4.4 * (load - 1) +
      10 * spiral) *
    speedFactor;
  const drag =
    (target - speed) *
      (0.4 + 0.055 * speed) *
      (speed > target ? 1 - 0.75 * s.flow.momentum : 1) -
    1.9 * flare -
    0.04 * loss * speed ** 2;
  const acceleration = add(
    scale(forward(s.heading), drag),
    forward(s.heading + Math.PI / 2),
    speed * s.yawRate,
  );
  // Relax sideslip without adding wind a second time.
  const lateral = forward(s.heading + Math.PI / 2);
  let result = add(acceleration, lateral, -dot(air, lateral) * 1.5);
  result.z = clamp(
    (-sink - air.z) * 2.4 + 3.4 * flare + 2 * s.pitch - g * loss,
    -g,
    8,
  );
  // Speed left over from a spiral carries more than the weight once the bank
  // is gone. The wing climbs until that speed is used up.
  const excess = s.flow.momentum * clamp((speed / target) ** 2 - 1, 0, 1);
  result.z += profile.zoom * g * excess * Math.cos(s.roll);
  const climb =
    -profile.slowing *
    g *
    s.flow.momentum *
    clamp(air.z / Math.max(6, speed), 0, 1);
  // Pulling out of the dive turns the sink that the bank no longer needs
  // into speed.
  const dive = profile.pullOut * s.flow.momentum * Math.max(0, -air.z - sink);
  result = add(result, forward(s.heading), climb + dive);
  const lift = manoeuvreForce(s, add(result, v(0, 0, g)), relative, g);
  return rotationForce(s, lift, air, relative.wingAir, g, speedFactor);
}
// The pull common to both sides. A little outside brake in a turn is none.
const bothBrakes = ({ left, right }: Pick<Controls, "left" | "right">) =>
  Math.max(0, 2 * Math.min(left, right) - Math.max(left, right));
// External aerodynamic force acts on the wing. Internal damping acts in
// opposite directions. A slack line transmits no impulse.
function integrate(s: State, input: Controls, wind: Vec, windBank: number) {
  const { pilot, wing } = s,
    gravity = v(0, 0, -g);
  let lift = aerodynamic(s, input, wind, windBank);
  if (s.pilotHit || s.wingHit) {
    const air = sub(wing.velocity, wind),
      q = clamp(Math.hypot(air.x, air.y) ** 2 / profile.trim ** 2, 0, 1.2);
    s.fill *= Math.exp(
      -dt *
        ((1 - Math.min(1, q)) * 0.85 +
          (s.canopy.left + s.canopy.right) * 0.35 +
          (s.wingHit ? 3 : 0)),
    );
    lift = add(
      v(
        0,
        0,
        s.wingHit
          ? 0
          : (g *
              q *
              s.fill *
              (effectiveArea(s.inflation.left) +
                effectiveArea(s.inflation.right))) /
              2,
      ),
      air,
      -0.16 * (1 + s.canopy.left + s.canopy.right),
    );
  }
  const delta = sub(wing.p, pilot.p),
    n = unit(delta);
  const diff = sub(wing.velocity, pilot.velocity);
  const swing = add(diff, n, -dot(diff, n));
  const ahead = forward(s.heading),
    right = forward(s.heading + Math.PI / 2);
  const sideways = dot(swing, right);
  const along = add(swing, right, -sideways);
  const { damping: loss } = wings[s.wingClass];
  const both = clamp(bothBrakes(s.canopy) / 0.35);
  const open = 1 - clamp(Math.max(s.canopy.left, s.canopy.right) / 0.5);
  // Drag of both brakes stops a wing surging ahead over the pilot. Behind,
  // swinging back or out to one side it does not hold the wing.
  const level = clamp(1 - 2.5 * Math.abs(dot(n, right)));
  // The trailing edge follows the lines at once, the airflow later.
  const { travel } = wings[s.wingClass];
  const firm = clamp(bothBrakes(input) / travel / 0.5);
  const over = clamp(1 + dot(n, ahead) / 0.1);
  const surge =
    dot(swing, ahead) > 0
      ? profile.surgeBrake * firm * over * level * (1 - s.flow.separation)
      : 0;
  // Air drag on the swinging wing grows with its speed.
  const drag = (loss * (1 - Math.abs(s.flow.sat))) / profile.trim;
  const calm =
    loss *
    (1 -
      Math.max(
        0.95 * s.flow.transfer * (1 - Math.abs(s.flow.sat)),
        0.25 * Math.abs(s.flow.sat),
        profile.loose * established(s),
      ));
  const damping =
    s.tension > 0
      ? add(
          scale(
            along,
            calm *
              (profile.settling +
                profile.openPitchSettling * open -
                profile.brakedPitchSettling * both * (1 - s.flow.separation)) +
              drag * profile.foreDamping * length(along) +
              surge * (1 - Math.abs(s.flow.sat)),
          ),
          right,
          (calm * (profile.settling + profile.openRollSettling * open) +
            drag * profile.sideDamping * Math.abs(sideways)) *
            sideways,
        )
      : v();
  // The common part leaves the motion of the combined mass unchanged.
  const common =
    s.pilotHit || s.wingHit
      ? v()
      : scale(ahead, (1 - profile.brakeLeverage) * dot(lift, ahead));
  lift = sub(lift, common);
  pilot.velocity = add(pilot.velocity, common, dt);
  wing.velocity = add(wing.velocity, common, dt);
  pilot.velocity = add(pilot.velocity, add(gravity, damping, f), dt);
  wing.velocity = add(
    wing.velocity,
    add(add(gravity, lift, 1 / f), damping, f - 1),
    dt,
  );
  pilot.p = add(pilot.p, pilot.velocity, dt);
  wing.p = add(wing.p, wing.velocity, dt);
  const line = sub(wing.p, pilot.p),
    distance = length(line),
    stretch = distance - profile.line;
  // Resolve the airborne orientation before terrain support translates the
  // bodies. Settling fabric keeps its impact direction as it deflates.
  if (!s.wingHit && !s.pilotHit && distance > 0) updateSupport(s, line);
  s.tension = 0;
  if (stretch > 0) {
    const dir = unit(line),
      impulse = Math.max(0, dot(sub(wing.velocity, pilot.velocity), dir));
    pilot.p = add(pilot.p, dir, stretch * f);
    wing.p = add(wing.p, dir, -stretch * (1 - f));
    pilot.velocity = add(pilot.velocity, dir, impulse * f);
    wing.velocity = add(wing.velocity, dir, -impulse * (1 - f));
    s.tension = (impulse * f) / (dt * g);
  } else if (!s.wingHit && !s.pilotHit && distance < profile.bodyClearance) {
    // Inelastic contact of two finite bodies. The line remains slack and
    // the tangential motion can carry the wing around the pilot.
    const dir = s.supportAxis;
    const overlap = profile.bodyClearance - distance;
    const closing = Math.max(0, dot(sub(pilot.velocity, wing.velocity), dir));
    pilot.p = add(pilot.p, dir, -overlap * f);
    wing.p = add(wing.p, dir, overlap * (1 - f));
    pilot.velocity = add(pilot.velocity, dir, -closing * f);
    wing.velocity = add(wing.velocity, dir, closing * (1 - f));
  }
}
function contact(
  s: State,
  world: Terrain,
  body: Contact["body"],
  previous: Vec[],
  next: Vec[],
) {
  const item = s[body],
    key = body === "pilot" ? "pilotHit" : "wingHit";
  if (!s[key]) {
    let hit: ReturnType<Terrain["sweep"]>;
    for (let i = 0; i < previous.length; i++) {
      const h = world.sweep(previous[i], next[i]);
      if (h && (!hit || h.fraction < hit.fraction)) hit = h;
    }
    if (hit) {
      const { position: p, fraction } = hit;
      const { normal, water } = world.surface(p.x, p.y),
        vn = dot(item.velocity, normal);
      s[key] = {
        body,
        tick: s.tick + fraction,
        position: p,
        water,
        normalSpeed: Math.max(0, -vn),
        tangentSpeed: length(add(item.velocity, normal, -vn)),
        ...wingPose(s).angles(),
      };
      item.p = mix(previous[0], item.p, fraction);
    }
  }
  if (!s[key]) return;
  let floor = world.surface(item.p.x, item.p.y);
  let rise = floor.height - item.p.z;
  if (body === "wing") {
    // Keep the remaining fabric above the highest support under its shape.
    for (const point of wingPose(s).points()) {
      const surface = world.surface(point.x, point.y);
      const depth = surface.height - point.z;
      if (depth > rise) {
        rise = depth;
        floor = surface;
      }
    }
  }
  if (rise >= -0.002) {
    const { normal, water } = floor;
    item.p = add(item.p, v(0, 0, rise));
    const flat = add(item.velocity, normal, -dot(item.velocity, normal));
    const friction = water
      ? 12
      : body === "pilot"
        ? 1.5 + s.canopy.left + s.canopy.right
        : 0.95;
    const resistance = friction + Math.min(1000, 10 / (length(flat) || 0.001));
    item.velocity = scale(flat, Math.max(0, 1 - dt * resistance));
  }
}
function respond(s: State, input: Controls) {
  const { travel } = wings[s.wingClass];
  const target = {
    left: clamp(input.left / travel),
    right: clamp(input.right / travel),
    weight: input.weight,
  };
  for (const key of ["left", "right", "weight"] as const)
    s.canopy[key] += (target[key] - s.canopy[key]) * profile.brakeResponse * dt;
}

// The wing meets a thermal before the pilot does. Rising air holds it back,
// so it tips behind the pilot on the way in and surges ahead on the way out.
// The swing follows the change of lift: gentle in weak air, sharp at the
// edge of a strong thermal. A half that enters alone also lags behind. That
// yaw softens the turn away from the lift that its extra lift causes.
function meetThermal(s: State, left: number, right: number) {
  const last = s.updraft;
  s.updraft = { left, right };
  if (!last) return;
  const inward = left - last.left,
    other = right - last.right;
  if (!inward && !other) return;
  const attached =
    ((1 - s.flow.separation) *
      (1 - Math.abs(s.flow.sat)) *
      (1 - s.flow.spiral)) /
    Math.sqrt(wings[s.wingClass].damping);
  const kick = (-profile.thermalPitch * attached * (inward + other)) / 2;
  const ahead = forward(s.heading);
  s.wing.velocity = add(s.wing.velocity, ahead, kick * (1 - f));
  s.pilot.velocity = add(s.pilot.velocity, ahead, -kick * f);
  s.yawRate += profile.thermalYaw * attached * (other - inward);
}

const leftPanel = foil(-0.65, Math.PI / 2);
const rightPanel = foil(0.65, Math.PI / 2);

export function step(s: State, input: Controls, world: Terrain) {
  if (s.finished) return;
  const p = s.pilot.p,
    before = wingPose(s);
  const wind = sampleAir(
    s.weather,
    atCanopy(s.weather) ? before.p : p,
    s.tick * dt,
    world,
  );
  // Only differential vertical flow drives a roll moment. Common motion
  // of the air mass is already included in the relative velocity.
  let windBank = 0;
  if (atCanopy(s.weather) && !s.pilotHit && !s.wingHit) {
    const air = (node: ReturnType<typeof foil>) =>
      sampleAtmosphere(
        s.weather,
        before.materialPoint(node),
        s.tick * dt,
        world,
      );
    const left = air(leftPanel),
      right = air(rightPanel);
    windBank = clamp(0.13 * (left.wind.z - right.wind.z), -0.38, 0.38);
    if (!s.launch) meetThermal(s, left.thermal, right.thermal);
  }
  if (s.launch) {
    respond(s, input);
    groundStep(s, input, world, wind, windBank);
    if (world.surface(s.pilot.p.x, s.pilot.p.y).water) {
      s.launch = null;
      contact(s, world, "pilot", [s.pilot.p], [s.pilot.p]);
    }
    s.tick++;
    s.outside = !contains(world.grids.at(-1)!, s.pilot.p.x, s.pilot.p.y);
    s.finished = s.outside;
    return;
  }
  integrate(s, input, wind, windBank);
  const after = wingPose(s);
  if (s.wingHit) contact(s, world, "wing", [before.p], [after.p]);
  else {
    const ceiling = world.ceiling(before.p, after.p, 7);
    if (Math.min(before.p.z, after.p.z) <= ceiling + 7) {
      const a = before.points(),
        b = after.points();
      const from = [before.p],
        to = [after.p];
      for (let i = 1; i < a.length; i++)
        if (Math.min(a[i].z, b[i].z) <= ceiling) {
          from.push(a[i]);
          to.push(b[i]);
        }
      contact(s, world, "wing", from, to);
    }
  }
  contact(s, world, "pilot", [p], [s.pilot.p]);
  s.tick++;
  s.outside = !contains(world.grids.at(-1)!, s.pilot.p.x, s.pilot.p.y);
  s.finished =
    s.outside ||
    !!(
      s.pilotHit &&
      s.tick - s.pilotHit.tick > 4 / dt &&
      length(s.pilot.velocity) < 0.15 &&
      s.fill < 0.15
    );
}
