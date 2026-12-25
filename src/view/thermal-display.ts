import type { Frame, TrackPoint } from "../sim/session";
import type de from "../ui/de.json";
import { relativePoint, thermalAssistant } from "./thermal-assistant";

const ink = "#092734",
  mint = "#65f6bd",
  gold = "#ffca4b",
  blue = "#70d9ff";

export function drawThermal(
  ctx: CanvasRenderingContext2D,
  s: Pick<Frame, "p" | "tick" | "heading" | "airborne" | "vario">,
  track: readonly TrackPoint[],
  labels: typeof de.thermalLabels,
  vario: string,
) {
  const { samples, circle } = thermalAssistant(s.airborne ? track : [], s.tick);
  const centre = circle ?? s.p;
  const radius = circle
    ? Math.max(
        ...samples.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y)),
      )
    : 0;
  const range = Math.max(50, Math.ceil((radius + 5) / 25) * 25);
  function project(p: { x: number; y: number }) {
    const { x, y } = relativePoint(centre, p, s.heading);
    return { x: 240 + (x * 175) / range, y: 223 + (y * 175) / range };
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    color = "white",
  ) {
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px Arial, sans-serif";
    ctx.fillText(value, x, y, width);
  }
  function dot(
    x: number,
    y: number,
    r: number,
    fill: string,
    edge: string,
    width: number,
  ) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = width;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
  function arrow(
    x: number,
    y: number,
    angle: number,
    color: string,
    scale: number,
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(17, 17);
    ctx.lineTo(0, 10);
    ctx.lineTo(-17, 17);
    ctx.closePath();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, 768, 450);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 480, 450);
  ctx.clip();
  dot(240, 223, 175, "#113748", "#567482", 4);
  dot(240, 223, 87.5, "#173f4e", "#567482", 3);
  for (let i = samples.length - 1; i >= 0; i--) {
    const p = samples[i],
      { x, y } = project(p);
    const color = p.climb > 0.1 ? mint : p.climb < -0.1 ? "#ff8c70" : "#b2c7cb";
    dot(x, y, 6 + Math.min(Math.abs(p.climb), 4) * 3, color, ink, 2);
  }
  if (circle) dot(240, 223, 10, blue, ink, 4);
  const pilot = project(s.p);
  arrow(pilot.x, pilot.y, 0, "white", 1.08);
  if (circle?.core) {
    const p = project(circle.core);
    dot(p.x, p.y, 25, "transparent", ink, 14);
    dot(p.x, p.y, 25, "transparent", gold, 7);
  }
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, 480, 44);
  ctx.fillRect(0, 401, 480, 49);
  text(labels.title, 240, 37, 38, 355);
  dot(32, 424, 12, mint, ink, 1);
  text("+", 66, 438, 42, 45);
  dot(118, 424, 12, "#ff8c70", ink, 1);
  text("−", 152, 438, 42, 45);
  text(range + " m", 376, 438, 38, 182, blue);
  ctx.restore();

  ctx.fillStyle = "#eaf3e9";
  ctx.fillRect(480, 0, 288, 270);
  text("VARIO  m/s", 624, 43, 37, 246, ink);
  text(vario, 624, 121, 86, 266, s.vario > 0 ? "#00634f" : ink);
  ctx.fillStyle = "#c8ddd9";
  ctx.fillRect(480, 135, 288, 135);
  text(labels.mean, 624, 179, 38, 246, ink);
  text(
    circle ? (circle.mean > 0 ? "+" : "") + circle.mean.toFixed(1) : "—",
    624,
    255,
    79,
    265,
    ink,
  );
  if (circle?.core) {
    const { x, y } = relativePoint(circle, circle.core, s.heading);
    const metres = Math.round(Math.hypot(x, y));
    if (metres < 6) {
      text(labels.steady, 624, 385, 57, 260, mint);
    } else {
      text(labels.shift, 624, 321, 37, 264, gold);
      arrow(536, 383, Math.atan2(x, -y), gold, 1.65);
      text("~" + metres + " m", 665, 406, 59, 182, gold);
    }
  } else {
    const lift = samples.slice(0, 8).some((p) => p.climb > 0.3);
    text(
      circle ? labels.unclear : lift ? labels.circle : labels.search,
      624,
      384,
      55,
      254,
    );
  }
  ctx.restore();
}
