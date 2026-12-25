import {
  distanceTo,
  task,
  type Attempt,
  type Course,
} from "../sim/cross-country";
import { hz } from "../sim/input";
import { mix, v } from "../sim/math";
import type { Flight } from "../sim/session";
import type de from "./de.json";

type Labels = typeof de.xc;
const clock = (seconds: number) =>
  Math.floor(seconds / 60) +
  ":" +
  String(Math.floor(seconds % 60)).padStart(2, "0");
export function courseStatus(attempt: Attempt, tick: number, t: Labels) {
  const index = attempt.passes.length;
  const label =
    attempt.target === attempt.route.goal
      ? t.goal + " ≥ " + task.goalHeight + " m"
      : "T" +
        (index + 1) +
        " · " +
        Math.floor(attempt.gain) +
        "/" +
        task.gain +
        " m";
  return {
    label,
    time: clock(Math.max(0, Math.ceil(task.seconds - tick / hz))),
  };
}

function routeDiagram(route: Course, flight: Flight, t: Labels) {
  const { world } = flight;
  const start = v(...world.area.scenarios.flight.at);
  const length = distanceTo(start, route.goal);
  const points = Array.from({ length: 121 }, (_, i) => {
    const p = mix(start, route.goal, i / 120);
    return (
      18 + 5 * i + "," + (138 - world.surface(p.x, p.y).height / 25).toFixed(1)
    );
  });
  const stations = route.stations
    .map((station, i) => {
      const x = 18 + (600 * distanceTo(start, station)) / length;
      return `<g transform="translate(${x},0)">
      <path d="M-29 37a12 12 0 0 1 4-23a19 19 0 0 1 35 0a13 13 0 0 1 24 11a8 8 0 0 1-3 12Z" fill="#d2e8fa"/>
      <path d="M0 39V${138 - station.z / 25}" stroke="#77e6ce" stroke-width="3" stroke-dasharray="5 5"/>
      <circle cy="67" r="18" fill="#72e7c7"/>
      <text y="73" fill="#062c37">T${i + 1}</text></g>`;
    })
    .join("");
  return `<svg class="xc-plot" viewBox="0 0 636 145" role="img" aria-label="${t.diagram}">
    <path d="M18 145 L${points.join(" ")} L618 145" fill="#245263" stroke="#548292" stroke-width="2"/>
    <path d="M18 67H604" stroke="#fff9" stroke-width="2" stroke-dasharray="7 6"/>
    ${stations}
    <circle cx="18" cy="67" r="6" fill="white"/>
    <path d="M597 68V24h29l-7 10 7 10h-29" fill="#ffc16a" stroke="#ffc16a" stroke-width="3"/>
    <text x="576" y="95" fill="#ffc16a">${t.goal}</text>
    <text x="60" y="129" fill="white">0 km</text><text x="572" y="129" fill="white">${(length / 1000).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 2 })} km</text>
  </svg>`;
}

function report(attempt: Attempt, flight: Flight, t: Labels) {
  const end = attempt.last;
  const track = flight.track.filter((point) => point.tick <= end.tick);
  const samples = [
    { tick: 0, position: { z: flight.world.area.scenarios.flight.altitude } },
    ...track,
  ];
  const altitudes = samples.map((p) => p.position.z);
  const min =
    Math.floor(Math.min(task.goalHeight - 20, ...altitudes) / 50) * 50;
  const max = Math.ceil(Math.max(task.goalHeight + 20, ...altitudes) / 50) * 50;
  const x = (tick: number) => 68 + (tick / Math.max(1, end.tick)) * 546;
  const y = (alt: number) => 120 - (90 * (alt - min)) / (max - min);
  const points = samples
    .map((p) => x(p.tick).toFixed(1) + "," + y(p.position.z).toFixed(1))
    .join(" ");
  const reached = attempt.outcome === "low" || attempt.outcome === "success";
  const rows = attempt.route.stations
    .map((_, i) => {
      const pass = attempt.passes[i];
      return `<tr><th>T${i + 1}</th><td>${pass ? clock(pass.tick / hz) : "—"}</td><td>${pass ? "+" + Math.floor(pass.gain) + " m" : "—"}</td><td>${pass ? Math.floor(pass.altitude) + " m" : "—"}</td></tr>`;
    })
    .join("");
  return `<svg class="xc-plot" viewBox="0 0 636 145" role="img" aria-label="${t.profile}">
    ${[min, max].map((alt) => `<text x="33" y="${y(alt) + 6}" fill="#bcd5e5">${alt}</text>`).join("")}
    <path d="M68 ${y(task.goalHeight)}H614" stroke="#ffc16a" stroke-dasharray="6 4"/>
    <polyline points="${points}" fill="none" stroke="#72e7c7" stroke-width="3"/>
    ${attempt.passes.map((p, i) => `<circle cx="${x(p.tick)}" cy="${y(p.altitude)}" r="6" fill="#fff"/><text x="${x(p.tick)}" y="${y(p.altitude) - 10}" fill="white">T${i + 1}</text>`).join("")}
    </svg>
    <div class="comparison"><table><thead><tr><th>${t.station}</th><th>${t.elapsed}</th><th>${t.gain}</th><th>${t.height}</th></tr></thead><tbody>${rows}
    <tr><th>${t.goal}</th><td>${reached ? clock(end.tick / hz) : "—"}</td><td>—</td><td>${reached ? Math.floor(end.position.z) + " m" : "—"}</td></tr>
    </tbody></table></div>`;
}

export function coursePanel(
  route: Course,
  flight: Flight,
  attempt: Attempt | undefined,
  language: typeof de,
  btn: (id: string, label: string, primary?: boolean, icon?: string) => string,
) {
  const t = language.xc;
  const result = attempt?.outcome;
  const status = attempt && courseStatus(attempt, attempt.last.tick, t);
  const reserve = attempt
    ? Math.floor(attempt.last.position.z - task.goalHeight)
    : 0;
  const details =
    attempt && result && status
      ? `<div class="row"><span>${t.elapsed} · ${clock(attempt.last.tick / hz)}</span><b>${result === "success" || result === "low" ? t.arrived + " · " + Math.floor(attempt.last.position.z) + " m" : t.remaining + " · " + status.label}</b></div>
      ${report(attempt, flight, t)}<p>${result === "success" || result === "low" ? `<strong>${t.reserve} · ${reserve >= 0 ? "+" : ""}${reserve} m</strong> · ${t.report}` : attempt.target === route.goal ? t.finish : t.rules}</p>`
      : `<div class="conditions"><div>${t.lift}<b>+${task.gain} m</b></div><div>${t.goal}<b>≥ ${task.goalHeight} m</b></div><div>${t.time}<b>${clock(task.seconds)}</b></div></div>
      ${routeDiagram(route, flight, t)}<p>${t.rules} ${t.finish}</p><p>${t.hint}</p><p>${t.nav}</p>`;
  return `<div class="panel training xc" data-outcome="${result ?? "briefing"}">
    <div class="kicker">${t.course}</div><h2>${result ? t[result] : t.title}</h2>${details}
    ${result ? btn("restart", language.restart, true, "↻") : btn("depart", t.start, true, "↗")}
    <div class="training-links">${result ? btn("course", t.briefing) : ""}${btn("training", language.training.title)}${btn("menu", language.menu)}</div>
  </div>`;
}
