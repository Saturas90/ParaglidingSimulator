import { center, type Terrain } from "../sim/area";
import { rad } from "../sim/math";
import type { Frame } from "../sim/session";
import { rimRatio } from "../sim/thermals";
import { angleText, type Readings } from "./flight-display";
import { arrivalHeight, mapView, mapWind, type Navigation } from "./navigation";
import { terrainMap } from "./terrain-map";

const ink = "#092734",
  gold = "#ffca4b",
  mint = "#65f6bd";

export function navigationDisplay(
  ctx: CanvasRenderingContext2D,
  world: Terrain,
) {
  const field = world.area.task.polygon;
  const meadow = center(field);
  meadow.z = world.surface(meadow.x, meadow.y).height;
  const raster = terrainMap(world, true);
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
  function stroke(color: string, width: number) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function badge(x: number, y: number, w: number, h: number) {
    ctx.fillStyle = "rgba(5,31,43,.9)";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 13);
    ctx.fill();
  }
  return (s: Frame, nav: Navigation, r: Readings) => {
    const target = nav.course?.target ?? meadow;
    const view = mapView(s.p, target, nav.near);
    const { m, project, flag } = view;
    const pilot = project(s.p);
    const accent = r.overField ? mint : gold;
    const pixel = m * 2.5;
    const { map, overlay, ox, oy } = raster(
      s,
      view.x,
      view.y,
      pixel,
      nav.thermals,
    );
    const tile = project({ x: ox, y: oy });
    ctx.save();
    ctx.textAlign = "center";
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 512, 450);
    ctx.clip();
    ctx.drawImage(map, tile.x - 360, tile.y - 360, 720, 720);
    if (overlay) {
      ctx.drawImage(overlay, tile.x - 360, tile.y - 360, 720, 720);
      for (const cell of s.cells) {
        // The overlay already carries the outline of a sustained thermal.
        if (cell.shape) continue;
        const c = project(cell),
          radius = cell.radius / m;
        if (
          c.x + radius * rimRatio < 0 ||
          c.x - radius * rimRatio > 512 ||
          c.y + radius * rimRatio < 0 ||
          c.y - radius * rimRatio > 450
        )
          continue;
        // Break lift and sink arcs where they intersect a hillside.
        for (const ratio of [0.72, (1 + rimRatio) / 2]) {
          const size = radius * ratio;
          if (size < 3) continue;
          ctx.beginPath();
          let gap = true;
          for (let i = 0; i <= 64; i++) {
            const angle = (i * Math.PI) / 32;
            const x = Math.cos(angle) * size,
              y = Math.sin(angle) * size;
            if (
              world.surface(cell.x + x * m, cell.y - y * m).height > s.wing.z
            ) {
              gap = true;
              continue;
            }
            if (gap) ctx.moveTo(c.x + x, c.y + y);
            else ctx.lineTo(c.x + x, c.y + y);
            gap = false;
          }
          stroke(ratio < 1 ? "#00ffde" : "#ff8b38", Math.min(5, size / 3));
        }
      }
    }

    ctx.lineJoin = "round";
    if (nav.course?.path) {
      ctx.beginPath();
      for (const point of nav.course.path) {
        const at = project(point);
        ctx.lineTo(at.x, at.y);
      }
      stroke(ink, 8);
      stroke(gold, 4);
      for (const point of nav.course.path) {
        const at = project(point);
        ctx.beginPath();
        ctx.arc(at.x, at.y, 8, 0, Math.PI * 2);
        ctx.fillStyle = gold;
        ctx.fill();
        stroke(ink, 3);
      }
    }
    ctx.beginPath();
    ctx.moveTo(pilot.x, pilot.y);
    ctx.lineTo(flag.x, flag.y);
    stroke("#12313e99", 8);
    ctx.setLineDash([12, 10]);
    stroke("white", 4);
    ctx.setLineDash([]);

    if (nav.course?.target) {
      const zone = project(target);
      ctx.beginPath();
      ctx.arc(zone.x, zone.y, nav.course.target.radius / m, 0, Math.PI * 2);
      ctx.fillStyle = "#ffca4b29";
      ctx.fill();
      stroke(ink, 8);
      stroke(accent, 4);
    }

    ctx.beginPath();
    for (const [x, y] of field) {
      const at = project({ x, y });
      ctx.lineTo(at.x, at.y);
    }
    ctx.closePath();
    ctx.fillStyle = "#a5ef77";
    ctx.fill();
    stroke(ink, 4);
    stroke(accent, 2);

    ctx.beginPath();
    for (const sample of nav.track.slice(-1200)) {
      const at = project(sample.position);
      ctx.lineTo(at.x, at.y);
    }
    ctx.lineTo(pilot.x, pilot.y);
    stroke("#421b32", 12);
    stroke("#ff6591", 6);

    const close = Math.hypot(flag.x - pilot.x, flag.y - pilot.y) < 86;
    ctx.save();
    ctx.translate(flag.x, flag.y);
    // Keep the pole at the projected centre, even beside the map labels.
    if (!view.offscreen) ctx.scale(flag.x > 467 ? -1 : 1, flag.y < 50 ? -1 : 1);
    // On final, offset the flag with a short leader from the field centre.
    if (close) {
      const shift = flag.x < pilot.x ? -62 : 32;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(shift, 0);
      stroke(ink, 8);
      stroke(accent, 4);
      ctx.translate(shift, 0);
    }
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -42);
    ctx.lineTo(36, -42);
    ctx.lineTo(29, -30);
    ctx.lineTo(36, -18);
    ctx.lineTo(0, -18);
    stroke(ink, 11);
    ctx.fillStyle = accent;
    ctx.fill();
    stroke(accent, 4);
    if (view.offscreen) {
      ctx.rotate(Math.atan2(flag.x - pilot.x, pilot.y - flag.y));
      ctx.beginPath();
      ctx.moveTo(-12, -7);
      ctx.lineTo(0, -20);
      ctx.lineTo(12, -7);
      stroke(ink, 11);
      stroke(gold, 6);
    }
    ctx.restore();

    ctx.save();
    ctx.translate(pilot.x, pilot.y);
    ctx.rotate(s.heading);
    if (close) ctx.scale(0.65, 0.65);
    ctx.beginPath();
    ctx.moveTo(0, -33);
    ctx.lineTo(24, 22);
    ctx.lineTo(0, 13);
    ctx.lineTo(-24, 22);
    ctx.closePath();
    stroke(ink, 10);
    ctx.fillStyle = "white";
    ctx.fill();
    ctx.restore();

    const northY = flag.y < 120 && flag.x < 86 ? 112 : 12;
    const varioY = flag.y < 120 && flag.x > 231 ? 112 : 12;
    badge(12, northY, 65, 58);
    text("N", 44, northY + 44, 45, 52);
    badge(277, varioY, 222, 58);
    text(
      r.vario + " m/s",
      388,
      varioY + 44,
      45,
      206,
      Number(r.vario) > 0 ? mint : "white",
    );
    const scale =
      [50, 100, 200, 500, 1000, 2000, 5000, 10000]
        .filter((n) => n / m <= 140)
        .at(-1) ?? 50;
    const length = scale / m;
    if (flag.y > 375 && flag.x < length + 174) ctx.translate(0, -110);
    badge(12, 382, length + 153, 56);
    ctx.fillStyle = "white";
    ctx.fillRect(25, 411, length, 5);
    for (const x of [25, 25 + length - 5]) ctx.fillRect(x, 396, 5, 20);
    text(
      scale >= 1000 ? scale / 1000 + " km" : scale + " m",
      length + 93,
      423,
      36,
      117,
    );
    ctx.restore();

    ctx.fillStyle = ink;
    ctx.fillRect(512, 0, 256, 450);
    ctx.fillStyle = accent;
    ctx.fillRect(536, 23, 7, 48);
    ctx.fillRect(543, 23, 37, 25);
    text(
      r.bearing === null ? "–" : angleText(r.bearing),
      670,
      68,
      61,
      155,
      accent,
    );
    text(r.distance, 640, 136, 59, 236);
    const arrival = arrivalHeight(s, target, nav.mass);
    ctx.fillStyle = "#eaf3e9";
    ctx.fillRect(512, 154, 256, 144);
    text(nav.course?.label ?? "ARR (m)", 640, 202, 44, 226, ink);
    text(
      nav.course?.time ??
        (arrival === null ? "—" : (arrival > 0 ? "+" : "") + arrival),
      640,
      281,
      84,
      232,
      nav.course || arrival === null
        ? ink
        : arrival > 0
          ? "#00634f"
          : "#ae390a",
    );

    const wind = mapWind(s.wind);
    if (wind.from !== null) {
      ctx.save();
      ctx.translate(552, 346);
      ctx.rotate(wind.from * rad);
      ctx.beginPath();
      ctx.moveTo(0, -27);
      ctx.lineTo(0, 27);
      ctx.moveTo(-20, 5);
      ctx.lineTo(0, 27);
      ctx.lineTo(20, 5);
      stroke("#73e9f9", 9);
      ctx.restore();
    }
    text(
      wind.from === null ? "WIND —" : angleText(wind.from),
      wind.from === null ? 640 : 672,
      367,
      59,
      170,
      "#88ebfb",
    );
    text(wind.speed + " m/s", 640, 432, 55, 230);
    ctx.restore();
  };
}
