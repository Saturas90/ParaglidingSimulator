import { center, inside, type Point } from "../sim/area";
import { rad } from "../sim/math";
import type { Frame } from "../sim/session";
import { distanceTo, type Checkpoint } from "../sim/cross-country";

type Sample = Pick<
  Frame,
  "p" | "height" | "speed" | "ground" | "vario" | "heading"
>;
const degrees = (angle: number) =>
  ((Math.round(angle / rad) % 360) + 360) % 360;

export function flightComputer(field: Point[]) {
  const meadow = center(field);
  return (s: Sample, checkpoint?: Checkpoint) => {
    const target = checkpoint ?? meadow;
    const east = target.x - s.p.x,
      north = target.y - s.p.y;
    const metres = Math.round(Math.hypot(east, north));
    const climb = Number(s.vario.toFixed(1));
    return {
      msl: Math.round(s.p.z),
      agl: Math.round(s.height),
      air: Math.round(s.speed * 3.6),
      ground: Math.round(s.ground * 3.6),
      vario: (climb > 0 ? "+" : "") + climb.toFixed(1),
      heading: degrees(s.heading),
      // A bearing directly over the marker has no useful direction.
      bearing: metres ? degrees(Math.atan2(east, north)) : null,
      distance:
        metres < 1000 ? metres + " m" : (metres / 1000).toFixed(2) + " km",
      overField: checkpoint
        ? distanceTo(s.p, checkpoint) <= checkpoint.radius
        : inside(field, s.p.x, s.p.y),
    };
  };
}

export type Readings = ReturnType<ReturnType<typeof flightComputer>>;
const ink = "#09191c",
  label = "#28454b",
  climb = "#00654e",
  sink = "#a43708";
const dial = "#0b2936",
  gold = "#ffc450",
  paper = "#f4f6e8";
export const angleText = (a: number) => String(a).padStart(3, "0") + "°";

// The entire LCD is one texture on the physical panel, including the compass.
export function drawDisplay(ctx: CanvasRenderingContext2D, r: Readings) {
  function text(
    value: string | number,
    x: number,
    y: number,
    size: number,
    color: string,
    width: number,
  ) {
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px Arial, sans-serif";
    ctx.fillText(String(value), x, y, width);
  }
  ctx.textAlign = "center";
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 488, 450);
  ctx.fillStyle = "#dce8df";
  ctx.fillRect(0, 0, 54, 450);
  ctx.fillStyle = "#8b9e9a";
  ctx.fillRect(54, 146, 434, 4);
  ctx.fillRect(54, 296, 434, 4);
  ctx.fillRect(269, 150, 4, 300);

  const rate = Number(r.vario);
  const extent = Math.min(10, Math.ceil(Math.abs(rate) * 2));
  for (let i = -10; i <= 10; i++) {
    const on = Math.sign(rate) === Math.sign(i) && Math.abs(i) <= extent;
    ctx.fillStyle = i === 0 ? ink : on ? (i > 0 ? climb : sink) : "#acbfba";
    const w = i % 5 === 0 ? 44 : 32;
    ctx.fillRect(50 - w, 217 - i * 21, w, 16);
  }
  text(r.vario, 212, 117, 127, rate > 0 ? climb : ink, 295);
  text("m/s", 418, 108, 66, ink, 117);

  function cell(x: number, y: number, name: string, value: number) {
    text(name, x, y + 44, 44, label, 196);
    text(value, x, y + 132, 92, ink, 199);
  }
  cell(162, 150, "MSL m", r.msl);
  cell(380, 150, "AGL m", r.agl);
  cell(162, 300, "AIR km/h", r.air);
  cell(380, 300, "GS km/h", r.ground);

  ctx.fillStyle = dial;
  ctx.fillRect(488, 0, 280, 450);
  text("HDG", 550, 54, 43, "#b9dbe0", 105);
  text(angleText(r.heading), 686, 56, 62, "white", 148);
  ctx.save();
  ctx.translate(628, 191);
  const north = -r.heading * rad;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6 + north;
    if (i === 0) {
      text("N", 104 * Math.sin(a), -104 * Math.cos(a) + 14, 43, "#6de8dc", 36);
    } else {
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = i % 3 === 0 ? "white" : "#8dacb6";
      ctx.fillRect(-5, -114, 10, i % 3 === 0 ? 25 : 14);
      ctx.restore();
    }
  }
  const accent = r.overField ? "#6ef6b7" : gold;
  ctx.fillStyle = accent;
  ctx.beginPath();
  if (r.bearing === null) {
    ctx.arc(0, 0, 47, 0, 2 * Math.PI);
    ctx.arc(0, 0, 25, 0, 2 * Math.PI, true);
  } else {
    ctx.rotate((r.bearing - r.heading) * rad);
    ctx.moveTo(0, -79);
    ctx.lineTo(59, 50);
    ctx.lineTo(0, 23);
    ctx.lineTo(-59, 50);
  }
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = accent;
  ctx.fillRect(525, 321, 8, 50);
  ctx.fillRect(533, 321, 39, 28);
  text(
    r.bearing === null ? "–" : angleText(r.bearing),
    659,
    368,
    62,
    accent,
    165,
  );
  text(r.distance, 628, 435, 60, "white", 254);
}
