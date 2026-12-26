import { perWing, type Wing } from "../sim/canopy";
import "./planner.css";
import { RouteMap } from "./route-map";
import { RouteHistory } from "./route-history";
import type { Flight } from "../sim/session";
import {
  legs,
  maxPoints,
  planIssue,
  preset,
  routePoints,
  routeVersion,
  waypoint,
  type Plan,
  type RouteResult,
  type RouteRun,
} from "../sim/route";
import type de from "./de.json";

type Labels = typeof de;
const kinds = ["open", "triangle"] as const;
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
const scoredTime = (r: RouteResult) => r.elapsed - (r.entry ?? 0);
const same = (a: Plan, b: Plan) =>
  a.kind === b.kind &&
  a.weather === b.weather &&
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
  private kind: Plan["kind"] = "open";
  private readonly map;
  readonly history;
  private readonly world;
  constructor({ world, state }: Flight) {
    this.world = world;
    this.areaName = world.area.id === "fassatal" ? "Fassatal" : "Monte Baldo";
    this.drafts = {
      open: preset("open", world.area.id),
      triangle: preset("triangle", world.area.id),
    };
    this.map = new RouteMap(world);
    this.history = perWing(
      (wing) =>
        new RouteHistory(world, [
          state.area,
          state.model,
          state.profile,
          routeVersion,
          "wing-" + wing,
        ]),
    );
  }
  get plan() {
    return this.drafts[this.kind];
  }
  private credited(r: RouteResult) {
    return sum(legs(this.world, r.plan).slice(0, r.reached));
  }
  edit(
    panel: HTMLElement,
    flight: Flight,
    lang: Labels,
    wing: Wing,
    report = this.history(wing).read(),
  ) {
    const t = lang.route,
      plan = this.plan;
    const error = planIssue(this.world, plan);
    const lengths = legs(this.world, plan);
    const scroll = panel.scrollTop;
    const refresh = () => this.edit(panel, flight, lang, wing, report);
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
    const full = plan.points.length === (plan.kind === "open" ? maxPoints : 3);
    panel.innerHTML = `<div class="plan-top"><div><div class="kicker">${this.areaName} · Lago ${wing} · ${lang.airStart}</div><h2>${t.title}</h2></div>${button("logbook", t.logbook + " ↗")}</div>
    <div class="planner-grid"><div class="plan-left">
    <div class="map-box"><canvas aria-label="${t.map}" width="960" height="640"></canvas><div class="map-tools">
      <button data-tool="out" aria-label="${t.zoomOut}">−</button><button data-tool="in" aria-label="${t.zoomIn}">+</button>${controls("fit", t.fit)}</div></div>
    <p class="map-note">${this.map.selected >= 0 ? t.replace + " " + waypoint(plan, this.map.selected) : full ? t.full : t.mapTip}</p>
    <div class="plan-controls"><b>${t.weather}</b><div class="plan-tabs">${skies.map((s) => `<button data-sky="${s}" aria-pressed="${s === plan.weather}">${t[s]}</button>`).join("")}</div></div>
    <p>${t[`${plan.weather}Tip`]}</p>
    <div class="plan-controls"><label>${t.radius}<select id="route-radius">${options([100, 150, 250], plan.radius, "m")}</select></label>
    <label>${t.limit}<select id="route-limit">${options([10, 20, 30], plan.minutes, "min")}</select></label></div>
    </div><div class="plan-right">
    <div class="plan-tabs">${kinds.map((k) => `<button data-kind="${k}" aria-pressed="${plan.kind === k}">${t[k]}</button>`).join("")}</div>
    <p>${plan.kind === "triangle" ? t.triangleTip : t.openTip}</p>
    <div class="plan-controls"><b>${t.points}</b><div>${controls("preset", t.reset)}${controls("clear", t.clear, !plan.points.length)}</div></div>
    <div class="route-list">${points}</div>
    <div class="plan-total" role="status">${error ? `<span>${t[error]}</span>` : `<b>${t.route}</b><strong>${km(sum(lengths))}</strong>`}</div>
    <p>${t.rules}</p>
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
    const radius = panel.querySelector<HTMLSelectElement>("#route-radius")!;
    const limit = panel.querySelector<HTMLSelectElement>("#route-limit")!;
    radius.onchange = () => {
      plan.radius = Number(radius.value) as Plan["radius"];
      refresh();
    };
    limit.onchange = () => {
      plan.minutes = Number(limit.value) as Plan["minutes"];
      refresh();
    };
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
    panel.querySelector<HTMLButtonElement>("[data-tool=clear]")!.onclick =
      () => {
        plan.points = [];
        this.map.selected = -1;
        refresh();
      };
    panel.querySelector<HTMLButtonElement>("[data-tool=preset]")!.onclick =
      () => {
        plan.points = preset(plan.kind, this.world.area.id).points;
        this.map.fit(plan);
        refresh();
      };
  }
  private footer(panel: HTMLElement, temporary: boolean, t: Labels["route"]) {
    const note = panel.querySelector<HTMLElement>(".plan-note")!;
    note.textContent = temporary ? t.temporary : t.saved;
    note.classList.toggle("temporary", temporary);
  }
  async log(panel: HTMLElement, lang: Labels, wing: Wing, load: () => void) {
    const t = lang.route;
    panel.innerHTML = `<div class="kicker">${this.areaName} · Lago ${wing}</div><h2>${t.logbook}</h2><p>${lang.training.loading}</p>`;
    const { recent, temporary } = await this.history(wing).read();
    if (!panel.isConnected) return;
    let kind: Plan["kind"] | "all" = "all";
    const show = () => {
      const rows = recent
        .filter((r) => kind === "all" || kind === r.plan.kind)
        .reverse();
      const wins = rows.filter((r) => r.outcome === "success");
      panel.innerHTML = `<div class="kicker">${this.areaName} · Lago ${wing}</div><div class="plan-top"><h2>${t.logbook}</h2>${button("planner", t.planner)}</div>
      <div class="plan-tabs">${(["all", ...kinds] as const).map((k) => `<button data-filter="${k}" aria-pressed="${kind === k}">${t[k]}</button>`).join("")}</div>
      <p>${t.recent}</p>
      <div class="conditions">${meter(t.rate, wins.length + " / " + rows.length)}${meter(t.total, km(sum(rows.map((r) => this.credited(r)))))}${meter(t.longest, km(Math.max(0, ...wins.map((r) => this.credited(r)))))}</div>
      ${!rows.length ? `<p class="empty">${t.empty}</p>` : `<div class="comparison log-table"><table><thead><tr><th>${t.flight}</th><th>${t.result}</th><th>${t.distance}</th><th>${t.time}</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr><th>${t[r.plan.kind]} · ${t[r.plan.weather]}</th><td>${lang.xc[r.outcome]}</td><td>${km(this.credited(r))}</td><td>${duration(r.elapsed)}</td><td><button data-load="${i}">${t.reload}</button></td></tr>`).join("")}</tbody></table></div>`}
      <p>${t.summary}</p><p class="plan-note"></p><div class="training-links">${button("menu", lang.menu)}</div>`;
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
  async debrief(panel: HTMLElement, run: RouteRun, lang: Labels, wing: Wing) {
    const r = run.result!,
      t = lang.route;
    const lengths = legs(this.world, r.plan);
    const timed = r.entry !== null || r.plan.kind === "open";
    panel.dataset.result = r.outcome;
    panel.innerHTML = `<div class="kicker">Lago ${wing} · ${t[r.plan.kind]} · ${t[r.plan.weather]}</div><h2>${lang.xc[r.outcome]}</h2>
    <div class="conditions">${meter(t.reached, r.reached + " / " + run.targets.length)}${meter(t.distance, km(this.credited(r)))}${meter(t.time, duration(r.elapsed))}</div>
    <div class="comparison"><table><thead><tr><th>${t.points}</th><th>${t.route}</th><th>${t.time}</th></tr></thead><tbody>${routePoints(
      r.plan,
    )
      .map(
        (_, i) =>
          `<tr><th>${waypoint(r.plan, i)} ${i === lengths.length - 1 ? t.finish : ""}</th><td>${!lengths[i] ? t.approach : km(lengths[i])}</td><td>${i < r.reached ? duration(run.splits[i]) : "—"}</td></tr>`,
      )
      .join("")}</tbody></table></div>
    <div class="row">${t.taskTime}<b>${timed ? duration(scoredTime(r)) : "—"}</b></div>
    <div class="row">${t.best}<b class="plan-best">—</b></div>
    <p>${t.summary}</p>
    <div class="choices">${button("restart", lang.restart, true)}${button("planner", t.planner)}</div>
    <div class="training-links">${button("logbook", t.logbook)}${button("menu", lang.menu)}</div>
    <p class="plan-note">${lang.training.loading}</p>`;
    const { recent, temporary } = await this.history(wing).read();
    if (!panel.isConnected) return;
    const best = recent
      .filter(
        (other) => other.outcome === "success" && same(other.plan, r.plan),
      )
      .map(scoredTime);
    if (best.length)
      panel.querySelector(".plan-best")!.textContent = duration(
        Math.min(...best),
      );
    this.footer(panel, temporary, t);
  }
}
