import { contains, type Terrain, type Point } from "../sim/area";
import { clamp } from "../sim/math";
import { pointLimit, routePoints, waypoint, type Plan } from "../sim/route";
import type { Flight } from "../sim/session";
import { triggerPlan } from "../sim/thermal-day";
import { terrainMap } from "../view/terrain-map";
import type de from "./de.json";

type Labels = typeof de.route;
export class RouteMap {
  private readonly raster;
  private readonly triggers;
  private x = 0;
  private y = 0;
  private span = 0;
  selected = -1;
  constructor(private readonly world: Terrain) {
    this.raster = terrainMap(world, true);
    this.triggers = triggerPlan(world);
  }
  fit(plan: Plan) {
    const points = [
      ...plan.points,
      this.world.area.scenarios.flight.at,
      [0, 0],
    ];
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    this.x = (Math.min(...xs) + Math.max(...xs)) / 2;
    this.y = (Math.min(...ys) + Math.max(...ys)) / 2;
    this.span = Math.max(
      plan.kind === "free" ? 15000 : 4500,
      (Math.max(...xs) - Math.min(...xs)) * 1.18 + 900,
      (Math.max(...ys) - Math.min(...ys)) * 1.92 + 1500,
    );
    this.selected = -1;
  }
  bind(
    panel: HTMLElement,
    flight: Flight,
    plan: Plan,
    t: Labels,
    refresh: () => void,
  ) {
    const canvas = panel.querySelector("canvas")!;
    const ctx = canvas.getContext("2d")!;
    const { width: w, height: h } = canvas;
    const grid = this.world.grids.at(-1)!;
    if (!this.span) this.fit(plan);
    const px = ([x, y]: Point): Point => [
      w / 2 + ((x - this.x) * w) / this.span,
      h / 2 - ((y - this.y) * w) / this.span,
    ];
    const position = (e: PointerEvent): Point => {
      const box = canvas.getBoundingClientRect();
      return [
        ((e.clientX - box.left) * w) / box.width,
        ((e.clientY - box.top) * h) / box.height,
      ];
    };
    const metres = ([x, y]: Point): Point => [
      Math.round(this.x + ((x - w / 2) * this.span) / w),
      Math.round(this.y - ((y - h / 2) * this.span) / w),
    ];
    const start = this.world.area.scenarios.flight.at;
    const paint = () => {
      const { map } = this.raster(
        flight.current,
        this.x,
        this.y,
        this.span / 288,
        false,
        true,
      );
      ctx.drawImage(map, 0, (h - w) / 2, w, w);
      ctx.fillStyle = "#08293a26";
      ctx.fillRect(0, 0, w, h);
      ctx.lineJoin = "round";
      const circle = (p: Point, r: number, fill: string, stroke: string) => {
        ctx.beginPath();
        ctx.arc(...px(p), r, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 3;
        ctx.stroke();
      };
      const label = (text: string, x: number, y: number) => {
        ctx.font = "bold 24px Segoe UI";
        ctx.textAlign = "center";
        ctx.lineWidth = 7;
        ctx.strokeStyle = "#102d42";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = "white";
        ctx.fillText(text, x, y);
      };
      if (plan.weather !== "calm")
        for (const { at, climb } of this.triggers(plan.hour)) {
          if (climb < 0.4) continue;
          ctx.beginPath();
          ctx.arc(...px(at), 3 + 2 * climb, 0, Math.PI * 2);
          ctx.fillStyle = "#16e6c08c";
          ctx.fill();
          ctx.strokeStyle = "#0d4a4a";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      const fassa = this.world.area.id === "fassatal";
      if (fassa) {
        for (const [name, east, north] of [
          ["Rosengarten", -9842, -2445],
          ["Marmolada", 7749, -4625],
          ["Belvedere", 4033, -185],
          ["Langkofel", -1136, 5427],
          ["Piz Boè", 5984, 3645],
        ] as const) {
          const [x, y] = px([east, north]);
          if (x < 88 || x > w - 88 || y < 38 || y > h - 15) continue;
          circle([east, north], 6, "#fff", "#34454a");
          const right = name === "Belvedere";
          label(
            name,
            right ? x + 24 + ctx.measureText(name).width / 2 : x,
            y - 14,
          );
        }
      }
      circle([0, 0], 9, "#bcfa8c", "#113543");
      const [fx, fy] = px([0, 0]);
      if (fx > 50 && fx < w - 50 && fy >= 0 && fy < h - 70)
        label(fassa ? "Ischia · Campitello" : t.land, fx, fy + 67);
      const points = routePoints(plan);
      if (plan.kind === "triangle" && plan.points.length < 3) points.pop();
      let prev = start;
      points.forEach((point, i) => {
        const [x, y] = px(prev),
          [u, b] = px(point);
        ctx.setLineDash(!i && plan.kind === "triangle" ? [12, 12] : []);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(u, b);
        ctx.lineWidth = 10;
        ctx.strokeStyle = "#0a3147cc";
        ctx.stroke();
        ctx.lineWidth = 5;
        ctx.strokeStyle = "#ffcc68";
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.save();
        ctx.translate((x + u) / 2, (y + b) / 2);
        ctx.rotate(Math.atan2(b - y, u - x));
        ctx.beginPath();
        ctx.moveTo(-8, -10);
        ctx.lineTo(8, 0);
        ctx.lineTo(-8, 10);
        ctx.lineWidth = 10;
        ctx.strokeStyle = "#102d42";
        ctx.stroke();
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#ffcc68";
        ctx.stroke();
        ctx.restore();
        prev = point;
      });
      circle(start, 14, "#7ce4d0", "#102d42");
      const [sx, sy] = px(start);
      label(fassa ? "Col Rodella" : t.start, sx, sy - 27);
      plan.points.forEach((p, i) => {
        const selected = this.selected === i;
        const color = selected ? "#fff" : "#ffd279";
        circle(p, (plan.radius * w) / this.span, "#ffcf6538", color);
        circle(p, 22, selected ? "#005959" : "#102d42", color);
        const [x, y] = px(p);
        label(waypoint(plan, i), x, y + 8);
      });
      label("N ↑", 45, 48);
      const scale =
        [50, 100, 200, 500, 1000, 2000, 5000, 10000]
          .filter((n) => (n * w) / this.span < 202)
          .at(-1) ?? 50;
      const length = (scale * w) / this.span;
      ctx.fillStyle = "#082435da";
      ctx.fillRect(18, h - 70, length + 34, 56);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(35, h - 28, length, 4);
      label(
        scale < 1000 ? scale + " m" : scale / 1000 + " km",
        35 + length / 2,
        h - 37,
      );
    };
    paint();
    const tool = (name: string) =>
      panel.querySelector<HTMLButtonElement>("[data-tool=" + name + "]")!;
    for (const [name, factor] of [
      ["in", 0.6],
      ["out", 1.65],
    ] as const)
      tool(name).onclick = () => {
        this.span = clamp(this.span * factor, 650, 75000);
        paint();
      };
    tool("fit").onclick = () => {
      this.fit(plan);
      refresh();
    };
    type Drag = {
      id: number;
      start: Point;
      index: number;
      origin: Point;
      dragged: boolean;
      point?: Point;
    };
    let drag: Drag | undefined;
    canvas.onpointerdown = (e) => {
      if (drag || e.button !== 0) return;
      const start = position(e);
      let index = -1,
        nearest = Math.max(24, (14 * w) / canvas.clientWidth);
      plan.points.forEach((p, i) => {
        const [x, y] = px(p),
          d = Math.hypot(x - start[0], y - start[1]);
        if (d < nearest) {
          nearest = d;
          index = i;
        }
      });
      drag = {
        id: e.pointerId,
        index,
        start,
        origin: [this.x, this.y],
        dragged: false,
        point: plan.points[index],
      };
      canvas.setPointerCapture(e.pointerId);
    };
    const moved = (e: PointerEvent, d: Drag) => {
      const [x, y] = position(e);
      d.dragged ||= Math.hypot(x - d.start[0], y - d.start[1]) > 7;
      return d.dragged;
    };
    canvas.onpointermove = (e) => {
      if (!drag || drag.id !== e.pointerId || !moved(e, drag)) return;
      const at = position(e);
      if (drag.index >= 0) {
        const p = metres(at);
        if (contains(grid, ...p)) plan.points[drag.index] = p;
      } else {
        this.x = clamp(
          drag.origin[0] + ((drag.start[0] - at[0]) * this.span) / w,
          grid.x,
          grid.x + (grid.nx - 1) * grid.step,
        );
        this.y = clamp(
          drag.origin[1] + ((at[1] - drag.start[1]) * this.span) / w,
          grid.y,
          grid.y + (grid.ny - 1) * grid.step,
        );
      }
      paint();
    };
    canvas.onpointercancel = () => {
      if (drag?.point) plan.points[drag.index] = drag.point;
      drag = undefined;
      paint();
    };
    canvas.onpointerup = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const d = drag;
      drag = undefined;
      if (d.index >= 0) {
        const p = metres(position(e));
        if (moved(e, d) && contains(grid, ...p)) plan.points[d.index] = p;
        else if (d.point) plan.points[d.index] = d.point;
        this.selected = moved(e, d) || this.selected === d.index ? -1 : d.index;
      } else if (!moved(e, d)) {
        const p = metres(position(e));
        if (!contains(grid, ...p)) return;
        if (this.selected >= 0) plan.points[this.selected] = p;
        else if (plan.points.length < pointLimit[plan.kind])
          plan.points.push(p);
        this.selected = -1;
      }
      refresh();
    };
  }
}
