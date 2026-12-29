import { perWing, type Wing } from "../sim/canopy";
import "./planner.css";
import { RouteMap } from "./route-map";
import { RouteHistory } from "./route-history";
import type { Flight } from "../sim/session";
import { score as landing } from "../sim/score";
import { xcRules, xcScore, type XcScore } from "../sim/xc-score";
import { scoreMap } from "./score-map";
import {
  isScored,
  legs,
  planIssue,
  pointLimit,
  preset,
  routePoints,
  routeVersion,
  startHours,
  waypoint,
  type Plan,
  type RouteResult,
  type RouteRun,
} from "../sim/route";
import type de from "./de.json";

type Labels = typeof de;
const kinds = ["free", "open", "triangle"] as const;
const skies = ["calm", "thermal", "changing"] as const;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const km = (m: number) =>
  (m / 1000).toLocaleString(document.documentElement.lang, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " km";
export const duration = (seconds: number) =>
  Math.floor(seconds / 60) +
  ":" +
  String(Math.floor(seconds % 60)).padStart(2, "0") +
  (seconds % 1 >= 0.5
    ? document.documentElement.lang === "de"
      ? ",5"
      : ".5"
    : "");
const decimal = (n: number, digits: number) =>
  n.toLocaleString(document.documentElement.lang, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
export const clock = (hour: number, unit: string) =>
  Math.floor(hour) +
  ":" +
  String(Math.round((hour % 1) * 60)).padStart(2, "0") +
  (unit && " " + unit);
type Rated = Pick<XcScore, "kind" | "metres" | "points">;
// For example "FAI triangle · 12.40 km · 24.80 points".
export const rated = (s: Rated, t: Labels["route"], brief = false) =>
  (brief ? "" : t.kinds[s.kind] + " · ") +
  km(s.metres) +
  " · " +
  decimal(s.points, 2) +
  " " +
  t.score;
const scoredTime = (r: RouteResult) => r.elapsed - (r.entry ?? 0);
const same = (a: Plan, b: Plan) =>
  a.kind === b.kind &&
  a.weather === b.weather &&
  a.hour === b.hour &&
  a.radius === b.radius &&
  a.minutes === b.minutes &&
  JSON.stringify(a.points) === JSON.stringify(b.points);
const button = (id: string, label: string, primary = false) =>
  `<button data-action="${id}" class="${primary ? "primary" : "link"}">${label}</button>`;
const meter = (title: string, value: string) =>
  `<div>${title}<b>${value}</b></div>`;
const options = (values: readonly number[], selected: number, unit: string) =>
  values
    .map(
      (n) =>
        `<option value="${n}" ${n === selected ? "selected" : ""}>${n} ${unit}</option>`,
    )
    .join("");
export class Planner {
  private readonly drafts;
  private readonly areaName;
  private kind: Plan["kind"] = "free";
  private readonly map;
  private readonly hours;
  readonly history;
  private readonly histories: RouteHistory[] = [];
  private readonly world;
  constructor({ world, state }: Flight) {
    this.world = world;
    this.areaName = world.area.name;
    this.drafts = {
      free: preset("free", world.area),
      open: preset("open", world.area),
      triangle: preset("triangle", world.area),
    };
    this.map = new RouteMap(world);
    this.hours = startHours(world);
    this.history = perWing((wing) => {
      const history = new RouteHistory(world, [
        state.area,
        state.model,
        state.profile,
        routeVersion,
        "wing-" + wing,
      ]);
      this.histories.push(history);
      return history;
    });
  }
  async flush() {
    await Promise.all(this.histories.map((history) => history.flush()));
  }
  get plan() {
    return this.drafts[this.kind];
  }
  // The thermal flight without waypoints, with the settings last chosen.
  get freeFlight(): Plan {
    const { free } = this.drafts;
    return isScored(free) ? free : { ...free, weather: "thermal" };
  }
  private credited(r: RouteResult) {
    return r.score?.metres ?? sum(legs(this.world, r.plan).slice(0, r.reached));
  }
  // Points for flying the planned route exactly.
  private expected(plan: Plan) {
    const { at } = this.world.area.scenarios.flight;
    return isScored(plan) ? xcScore([at, ...routePoints(plan)]) : undefined;
  }
  edit(
    panel: HTMLElement,
    flight: Flight,
    lang: Labels,
    wing: Wing,
    display: { thermalMap: boolean },
    report = this.history(wing).read(),
  ) {
    const t = lang.route,
      plan = this.plan,
      free = plan.kind === "free",
      expected = this.expected(plan);
    const error = planIssue(this.world, plan);
    const lengths = legs(this.world, plan);
    const scroll = panel.scrollTop;
    const refresh = () => this.edit(panel, flight, lang, wing, display, report);
    const controls = (name: string, text: string, disabled = false) =>
      `<button data-tool="${name}" ${disabled ? "disabled" : ""}>${text}</button>`;
    const points = plan.points
      .map(([x, y], i) => {
        const id = waypoint(plan, i);
        const move = (
          cmd: string,
          symbol: string,
          title: string,
          disabled = false,
        ) =>
          `<button data-move="${cmd}" aria-label="${title} · ${id}" ${disabled ? "disabled" : ""}>${symbol}</button>`;
        return `<div class="waypoint" data-index="${i}"><button data-move="pick" aria-pressed="${this.map.selected === i}"><b>${id}</b> ${plan.kind === "triangle" && !i ? t.approach : plan.kind === "open" && i === plan.points.length - 1 ? t.finish : t.turn} · ${Math.round(this.world.surface(x, y).height)} m</button>
      ${move("up", "↑", t.up, !i)}${move("down", "↓", t.down, i === plan.points.length - 1)}${move("delete", "×", t.remove)}</div>`;
      })
      .join("");
    const full = plan.points.length === pointLimit[plan.kind];
    const mapNote = free
      ? isScored(plan)
        ? t.mapThermals
        : ""
      : this.map.selected >= 0
        ? t.replace + " " + waypoint(plan, this.map.selected)
        : full
          ? t.full
          : t.mapTip;
    panel.innerHTML = `<div class="plan-top"><div><div class="kicker">${this.areaName} · ${lang.wings.names[wing]} · ${lang.airStart}</div><h2>${t.title}</h2></div>${button("logbook", t.logbook + " ↗")}</div>
    <div class="planner-grid"><div class="plan-left">
    <div class="map-box"><canvas aria-label="${t.map}" width="960" height="640"></canvas><div class="map-tools">
      <button data-tool="out" aria-label="${t.zoomOut}">−</button><button data-tool="in" aria-label="${t.zoomIn}">+</button>${controls("fit", t.fit)}</div></div>
    <p class="map-note">${mapNote}</p>
    <div class="plan-controls"><b>${t.weather}</b><div class="plan-tabs">${skies.map((s) => `<button data-sky="${s}" aria-pressed="${s === plan.weather}">${t[s]}</button>`).join("")}</div></div>
    <p>${t[`${plan.weather}Tip`]}</p>
    <div class="plan-controls">${isScored(plan) ? `<label>${t.hour}<select id="route-hour">${this.hours.map((h) => `<option value="${h}" ${h === plan.hour ? "selected" : ""}>${clock(h, lang.clock)}</option>`).join("")}</select></label>` : ""}
    ${free ? "" : `<label>${t.radius}<select id="route-radius">${options([100, 150, 250, 400], plan.radius, "m")}</select></label>`}
    <label>${t.limit}<select id="route-limit">${options([10, 20, 30, 60, 120, 240], plan.minutes, "min")}</select></label></div>
    ${isScored(plan) ? `<label class="plan-check"><input type="checkbox" id="route-thermals" ${display.thermalMap ? "checked" : ""}/> ${lang.thermalMap}</label>` : ""}
    </div><div class="plan-right">
    <div class="plan-tabs">${kinds.map((k) => `<button data-kind="${k}" aria-pressed="${plan.kind === k}">${t[k]}</button>`).join("")}</div>
    <p>${t[`${plan.kind}Tip`]}${free && isScored(plan) ? " " + t.searchTip : ""}</p>
    ${
      free
        ? ""
        : `<div class="plan-controls"><b>${t.points}</b><div>${controls("preset", t.reset)}${controls("clear", t.clear, !plan.points.length)}</div></div>
    <div class="route-list">${points}</div>
    <div class="plan-total" role="status">${error ? `<span>${t[error]}</span>` : `<b>${t.route}</b><strong>${km(sum(lengths))}</strong>`}</div>`
    }
    ${!error && expected ? `<div class="plan-score"><b>${t.expected}</b><span>${rated(expected, t)}</span></div>` : ""}
    ${isScored(plan) ? `<details class="score-rules" ${free ? "open" : ""}><summary>${t.scoring}</summary><p>${t.scoreRules}</p></details>` : `<p>${t.noScore}</p>`}
    ${free ? "" : `<p>${t.rules}</p>`}
    <button class="primary" data-action="flyRoute" ${error ? "disabled" : ""}>${t.fly} ↗</button>
    ${button("menu", lang.menu)}</div></div>
    <p class="plan-note">${lang.training.loading}</p>`;
    void report.then(({ temporary }) => {
      if (panel.isConnected) this.footer(panel, temporary, t);
    });
    panel.scrollTop = scroll;
    this.map.bind(panel, flight, plan, t, refresh);
    for (const el of panel.querySelectorAll<HTMLButtonElement>("[data-kind]")) {
      el.onclick = () => {
        this.kind = el.dataset.kind as Plan["kind"];
        this.map.fit(this.plan);
        refresh();
      };
    }
    for (const el of panel.querySelectorAll<HTMLButtonElement>("[data-sky]")) {
      el.onclick = () => {
        plan.weather = el.dataset.sky as Plan["weather"];
        refresh();
      };
    }
    const setting = (id: string, set: (value: number) => void) => {
      const select = panel.querySelector<HTMLSelectElement>("#route-" + id);
      if (!select) return;
      select.onchange = () => {
        set(Number(select.value));
        refresh();
      };
    };
    setting("hour", (n) => (plan.hour = n));
    setting("radius", (n) => (plan.radius = n as Plan["radius"]));
    setting("limit", (n) => (plan.minutes = n as Plan["minutes"]));
    const thermals = panel.querySelector<HTMLInputElement>("#route-thermals");
    if (thermals)
      thermals.onchange = () => (display.thermalMap = thermals.checked);
    for (const el of panel.querySelectorAll<HTMLButtonElement>("[data-move]")) {
      el.onclick = () => {
        const i = Number(el.parentElement!.dataset.index);
        const action = el.dataset.move;
        const points = plan.points;
        if (action === "pick")
          this.map.selected = this.map.selected === i ? -1 : i;
        else {
          this.map.selected = -1;
          const [point] = points.splice(i, 1);
          if (action !== "delete")
            points.splice(action === "up" ? i - 1 : i + 1, 0, point);
        }
        refresh();
      };
    }
    const tool = (name: string, run: () => void) => {
      const el = panel.querySelector<HTMLButtonElement>(`[data-tool=${name}]`);
      if (!el) return;
      el.onclick = () => {
        run();
        refresh();
      };
    };
    tool("clear", () => {
      plan.points = [];
      this.map.selected = -1;
    });
    tool("preset", () => {
      plan.points = preset(plan.kind, this.world.area).points;
      this.map.fit(plan);
    });
  }
  private footer(panel: HTMLElement, temporary: boolean, t: Labels["route"]) {
    const note = panel.querySelector<HTMLElement>(".plan-note")!;
    note.textContent = temporary ? t.temporary : t.saved;
    note.classList.toggle("temporary", temporary);
  }
  async log(panel: HTMLElement, lang: Labels, wing: Wing, load: () => void) {
    const t = lang.route;
    panel.innerHTML = `<div class="kicker">${this.areaName} · ${lang.wings.names[wing]}</div><h2>${t.logbook}</h2><p>${lang.training.loading}</p>`;
    const { recent, temporary } = await this.history(wing).read();
    if (!panel.isConnected) return;
    let kind: Plan["kind"] | "all" = "all";
    const show = () => {
      const rows = recent
        .filter((r) => kind === "all" || kind === r.plan.kind)
        .reverse();
      const points = rows.map((r) => r.score?.points ?? 0);
      const wins = rows.filter((r) => r.outcome === "success");
      const tasks = rows.filter((r) => r.plan.kind !== "free");
      panel.innerHTML = `<div class="kicker">${this.areaName} · ${lang.wings.names[wing]}</div><div class="plan-top"><h2>${t.logbook}</h2>${button("planner", t.planner)}</div>
      <div class="plan-tabs">${(["all", ...kinds] as const).map((k) => `<button data-filter="${k}" aria-pressed="${kind === k}">${t[k]}</button>`).join("")}</div>
      <p>${t.recent}</p>
      <div class="conditions">${meter(t.totalPoints, decimal(sum(points), 2))}${meter(t.bestFlight, decimal(Math.max(0, ...points), 2))}${meter(t.total, km(sum(rows.map((r) => this.credited(r)))))}${meter(t.rate, wins.length + " / " + tasks.length)}</div>
      ${!rows.length ? `<p class="empty">${t.empty}</p>` : `<div class="comparison log-table"><table><thead><tr><th>${t.flight}</th><th>${t.result}</th><th>${t.score}</th><th>${t.distance}</th><th>${t.time}</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr><th>${t[r.plan.kind]} · ${t[r.plan.weather]}</th><td>${lang.xc[r.outcome]}</td><td>${r.score ? `<b>${decimal(r.score.points, 2)}</b> ${t.kinds[r.score.kind]}` : "—"}</td><td>${km(this.credited(r))}</td><td>${duration(r.elapsed)}</td><td><button data-load="${i}">${t.reload}</button></td></tr>`).join("")}</tbody></table></div>`}
      <p>${t.scoreRules}</p><p class="plan-note"></p><div class="training-links">${button("menu", lang.menu)}</div>`;
      this.footer(panel, temporary, t);
      for (const el of panel.querySelectorAll<HTMLButtonElement>(
        "[data-filter]",
      )) {
        el.onclick = () => {
          kind = el.dataset.filter as typeof kind;
          show();
        };
      }
      for (const el of panel.querySelectorAll<HTMLButtonElement>(
        "[data-load]",
      )) {
        el.onclick = () => {
          const plan = structuredClone(rows[Number(el.dataset.load)].plan);
          this.drafts[plan.kind] = plan;
          this.kind = plan.kind;
          this.map.fit(plan);
          load();
        };
      }
    };
    show();
  }
  async debrief(
    panel: HTMLElement,
    run: RouteRun,
    flight: Flight,
    lang: Labels,
    wing: Wing,
  ) {
    const r = run.result!,
      t = lang.route,
      free = r.plan.kind === "free",
      hit = flight.state.pilotHit;
    const lengths = legs(this.world, r.plan);
    const timed = r.entry !== null || r.plan.kind === "open";
    const { score } = run;
    // Touching down is the regular end of a free flight, not a failed task.
    const title =
      free && r.outcome === "contact" && hit
        ? lang[landing(hit, this.world.area.task.polygon).result]
        : lang.xc[r.outcome];
    panel.dataset.result = r.outcome;
    panel.innerHTML = `<div class="kicker">${lang.wings.names[wing]} · ${t[r.plan.kind]} · ${t[r.plan.weather]}${isScored(r.plan) ? " · " + clock(r.plan.hour, lang.clock) : ""}</div><h2>${title}</h2>
    ${
      isScored(r.plan)
        ? `<div class="conditions">${meter(t.score, decimal(score?.points ?? 0, 2))}${meter(score ? t.kinds[score.kind] : t.scoring, km(score?.metres ?? 0))}${meter(t.time, duration(r.elapsed))}</div>
    <canvas class="score-map" width="960" height="400" role="img" aria-label="${t.scoreMap}"></canvas>
    <p class="score-sum">${score ? `${decimal(score.metres / 1000, 3)} km × ${decimal(xcRules.factor[score.kind], 2)} = ${decimal(score.points, 2)} ${t.score}` : ""}${score?.gap ? ` · ${t.gap} ${km(score.gap)}` : ""}</p>`
        : free
          ? `<div class="conditions">${meter(t.time, duration(r.elapsed))}</div>`
          : `<div class="conditions">${meter(t.reached, r.reached + " / " + run.targets.length)}${meter(t.distance, km(this.credited(r)))}${meter(t.time, duration(r.elapsed))}</div>`
    }
    ${
      free
        ? ""
        : `<div class="comparison"><table><thead><tr><th>${t.points}</th><th>${t.route}</th><th>${t.time}</th></tr></thead><tbody>${routePoints(
            r.plan,
          )
            .map(
              (_, i) =>
                `<tr><th>${waypoint(r.plan, i)} ${i === lengths.length - 1 ? t.finish : ""}</th><td>${!lengths[i] ? t.approach : km(lengths[i])}</td><td>${i < r.reached ? duration(run.splits[i]) : "—"}</td></tr>`,
            )
            .join("")}</tbody></table></div>
    <div class="row">${t.taskTime}<b>${timed ? duration(scoredTime(r)) : "—"}</b></div>
    <div class="row">${t.best}<b class="plan-best">—</b></div>`
    }
    <div class="row">${t.top}<b>${Number.isFinite(run.top) ? Math.round(run.top) + " m MSL" : "—"}</b></div>
    ${isScored(r.plan) ? `<details class="score-rules"><summary>${t.scoring}</summary><p>${t.scoreRules}</p></details>` : `<p>${t.noScore}${free ? "" : " " + t.summary}</p>`}
    <div class="choices">${button("restart", lang.restart, true)}${button("planner", t.planner)}</div>
    <div class="training-links">${button("logbook", t.logbook)}${button("menu", lang.menu)}</div>
    <p class="plan-note">${lang.training.loading}</p>`;
    const map = panel.querySelector<HTMLCanvasElement>(".score-map");
    if (map) scoreMap(map, this.world, flight.current, run);
    const { recent, temporary } = await this.history(wing).read();
    if (!panel.isConnected) return;
    const best = recent
      .filter(
        (other) => other.outcome === "success" && same(other.plan, r.plan),
      )
      .map(scoredTime);
    const time = panel.querySelector(".plan-best");
    if (time && best.length) time.textContent = duration(Math.min(...best));
    this.footer(panel, temporary, t);
  }
}
